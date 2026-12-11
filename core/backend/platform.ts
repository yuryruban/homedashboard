import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient, Prisma } from '../../database/generated/client'
import { z } from 'zod'
import semver from 'semver'
import type { EventContract, Extension, Manifest, ServiceContract } from '../../packages/sdk'
import { manifests, ownership } from '../generated/manifests'
import { appearanceSchema, dashboardSchema, defaultDashboard, menuSchema, widgetsSchema } from '../../packages/sdk/system'
import { createHash } from 'node:crypto'

export const CONFIG = Symbol('config')
export function config() {
  const env = process.env
  const origin = new URL(env.APP_ORIGIN ?? 'http://127.0.0.1:5173')
  const production = env.NODE_ENV === 'production'
  if (!['http:', 'https:'].includes(origin.protocol) || origin.href !== origin.origin + '/') throw new Error('APP_ORIGIN должен содержать только origin')
  if (production && origin.protocol !== 'https:') throw new Error('Production требует HTTPS')
  const loopback = ['localhost', '127.0.0.1', '[::1]']
  const localOrigins = new Map<string, string>()
  if (env.NODE_ENV === 'development' && loopback.includes(origin.hostname)) {
    for (const hostname of loopback) {
      const alias = new URL(origin)
      alias.hostname = hostname
      localOrigins.set(alias.origin, alias.host)
    }
  }
  if (!env.DATABASE_URL) throw new Error('Задайте DATABASE_URL')
  const passwordHash = env.DASHBOARD_PASSWORD_HASH || undefined
  const password = env.DASHBOARD_PASSWORD || undefined
  if (!passwordHash && (production || !password || password.length < 12)) {
    throw new Error('Задайте Argon2id-хеш или локальный пароль длиной от 12 символов')
  }
  const hours = Number(env.SESSION_HOURS ?? '24')
  const port = Number(env.PORT ?? '3000')
  const loginLimit = Number(env.LOGIN_LIMIT ?? '6')
  if (!Number.isInteger(hours) || hours < 1 || hours > 720 ||
      !Number.isInteger(port) || port < 1 || port > 65535 ||
      !Number.isInteger(loginLimit) || loginLimit < 1 || loginLimit > 50) {
    throw new Error('Некорректный SESSION_HOURS, PORT или LOGIN_LIMIT')
  }
  return {
    origin: origin.origin, localOrigins, secure: origin.protocol === 'https:', port,
    host: env.BIND_HOST ?? '127.0.0.1', hours, passwordHash, password,
    databaseUrl: env.DATABASE_URL, loginLimit,
    trustedProxy: env.TRUST_LOCAL_PROXY === '1',
  }
}
export type Config = ReturnType<typeof config>

@Injectable()
export class Database extends PrismaClient {
  constructor(@Inject(CONFIG) config: Config) {
    super({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) })
  }
  async onModuleDestroy() { await this.$disconnect() }
}

export function validate<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) throw new BadRequestException(result.error.issues.map(issue =>
    `${issue.path.join('.') || 'request'}: ${issue.message}`))
  return result.data
}
export function journal(db: Prisma.TransactionClient, action: string, subject: string) {
  return db.journalEntry.create({ data: { action, subject } })
}

class ModuleState {
  private readonly flags = new Map<string, boolean>()
  private readonly draining = new Set<string>()
  private readonly work = new Map<string, Set<Promise<unknown>>>()
  private queue: Promise<unknown> = Promise.resolve()
  readonly manifests = new Map(manifests.map(manifest => [manifest.id, manifest]))

  constructor(private readonly db: Database) {}

  async initialize() {
    const rows = await this.db.moduleState.findMany()
    for (const manifest of manifests) this.flags.set(manifest.id, manifest.enabledByDefault)
    for (const row of rows) if (this.flags.has(row.id)) this.flags.set(row.id, row.enabled)
    for (const { id } of manifests) {
      if (this.flags.get(id) && !this.active(id)) {
        throw new Error(`${id}: активируйте обязательные зависимости в конфигурации выпуска`)
      }
    }
  }

  active(id: string): boolean {
    const manifest = this.manifests.get(id)
    return Boolean(this.flags.get(id) && !this.draining.has(id) && manifest &&
      Object.keys(manifest.requires).every(dependency => this.active(dependency)))
  }

  list() { return manifests.map(manifest => ({ ...manifest, enabled: this.active(manifest.id) })) }

  private dependents(id: string) {
    return manifests.filter(entry => entry.id !== id && this.active(entry.id) &&
      Object.keys(entry.requires).includes(id))
  }

  change(id: string, enabled: boolean) {
    const operation = this.queue.then(async () => {
      const manifest = this.manifests.get(id)
      if (!manifest) throw new NotFoundException('Модуль не установлен')
      if (this.flags.get(id) === enabled) return
      const invalid = enabled
        ? Object.keys(manifest.requires).filter(dependency => !this.active(dependency))
        : this.dependents(id).map(dependent => dependent.id)
      if (invalid.length) throw new ConflictException(
        `${enabled ? 'Сначала включите' : 'Сначала отключите'}: ${invalid.join(', ')}`)
      this.draining.add(id)
      try {
        await Promise.allSettled(this.work.get(id) ?? [])
        await this.db.$transaction(async tx => {
          await tx.moduleState.upsert({ where: { id }, create: { id, enabled }, update: { enabled } })
          await journal(tx, enabled ? 'module.enabled' : 'module.disabled', id)
        })
        this.flags.set(id, enabled)
      } finally { this.draining.delete(id) }
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }

  async run<T>(id: string, callback: () => Promise<T>): Promise<T> {
    if (!this.active(id)) throw new NotFoundException('Модуль отключен')
    const running = this.work.get(id) ?? new Set()
    this.work.set(id, running)
    const task = Promise.resolve().then(callback)
    running.add(task)
    try { return await task }
    finally {
      running.delete(task)
      if (!running.size) this.work.delete(id)
    }
  }
}

class ExtensionRegistry {
  readonly entries: Extension[] = manifests.flatMap(manifest => manifest.extensions.map(extension =>
    ({ ...extension, module: manifest.id, key: `${manifest.id}:${extension.id}` })))
  constructor(private readonly modules: ModuleState) {}
  active() { return this.entries.filter(entry => this.modules.active(entry.module)) }
}

class ServiceRegistry {
  private readonly services = new Map<string, { owner: string; implementation: unknown }>()
  constructor(private readonly modules: ModuleState) {}
  register<T>(owner: string, contract: ServiceContract<T>, implementation: T) {
    const key = `${contract.key}@${contract.version}`
    if (this.services.has(key)) throw new Error(`Сервис уже зарегистрирован: ${key}`)
    this.services.set(key, { owner, implementation })
  }
  async call<T, R>(consumer: Manifest, contract: ServiceContract<T>, use: (service: T) => Promise<R>): Promise<R | undefined> {
    const entry = this.services.get(`${contract.key}@${contract.version}`)
    if (!entry) return
    const range = consumer.requires[entry.owner] ?? consumer.optional[entry.owner]
    const provider = this.modules.manifests.get(entry.owner)!
    if (consumer.id !== entry.owner && (!range || !semver.satisfies(provider.version, range))) return
    if (!this.modules.active(entry.owner)) return
    return this.modules.run(entry.owner, () => use(entry.implementation as T))
  }
}

type Handler = (payload: unknown, tx: Prisma.TransactionClient, id: string) => Promise<void>
class EventBus {
  private readonly handlers = new Map<string, { owner: string; name: string; version: number; handle: Handler }>()
  private readonly log = new Logger('EventBus')
  constructor(private readonly db: Database, private readonly modules: ModuleState) {}

  subscribe<T>(owner: string, key: string, contract: EventContract<T>,
    handle: (payload: T, tx: Prisma.TransactionClient, id: string) => Promise<void>) {
    const subscriber = `${owner}:${key}`
    if (this.handlers.has(subscriber)) throw new Error(`Подписчик уже зарегистрирован: ${subscriber}`)
    this.handlers.set(subscriber, { owner, name: contract.name, version: contract.version,
      handle: (payload, tx, id) => handle(contract.payload.parse(payload), tx, id) })
  }

  async publish<T>(owner: string, contract: EventContract<T>, value: T, tx?: Prisma.TransactionClient) {
    if (!contract.name.startsWith(`${owner}.`)) throw new Error('Имя события должно начинаться с идентификатора модуля')
    const payload = contract.payload.parse(value) as Prisma.InputJsonValue
    const targets = [...this.handlers].filter(([, handler]) =>
      handler.name === contract.name && handler.version === contract.version)
    if (!targets.length) return
    await (tx ?? this.db).outboxMessage.create({
      data: { name: contract.name, version: contract.version, owner, payload,
        deliveries: { create: targets.map(([subscriber]) => ({ subscriber })) } },
    })
  }

  async dispatch() {
    for (const [subscriber, handler] of this.handlers) {
      if (!this.modules.active(handler.owner)) continue
      try {
        await this.modules.run(handler.owner, async () => {
          const pending = await this.db.outboxDelivery.findMany({
            where: { subscriber, done: false, nextAt: { lte: new Date() } },
            orderBy: [{ nextAt: 'asc' }, { eventId: 'asc' }], take: 20,
            include: { event: true },
          })
          for (const row of pending) {
            try {
              await this.db.$transaction(async tx => {
                const claim = await tx.outboxDelivery.updateMany({
                  where: { eventId: row.eventId, subscriber, done: false },
                  data: { done: true },
                })
                if (claim.count) await handler.handle(row.event.payload, tx, row.eventId)
              })
            } catch {
              await this.db.outboxDelivery.updateMany({
                where: { eventId: row.eventId, subscriber, done: false },
                data: { attempts: { increment: 1 }, nextAt: new Date(Date.now() + Math.min(3600, 2 ** Math.min(row.attempts, 12)) * 1000) },
              })
              this.log.warn(`Повтор доставки запланирован для ${subscriber}`)
            }
          }
        })
      } catch {
        if (this.modules.active(handler.owner)) this.log.warn(`Ошибка диспетчера ${subscriber}`)
      }
    }
    await this.db.outboxMessage.deleteMany({ where: { deliveries: { every: { done: true } } } })
  }
}

type Model = Exclude<Extract<keyof Prisma.TransactionClient, string>, `$${string}`>
type Scoped<M extends Model> = Pick<Prisma.TransactionClient, M>
export interface ModuleContext<M extends Model = never> {
  db: Scoped<M>
  settings<T extends Prisma.InputJsonValue>(schema: z.ZodType<T>, defaults: T): {
    get(): Promise<T>; save(input: unknown): Promise<T>
  }
  transaction<R>(callback: (tx: Scoped<M>) => Promise<R>): Promise<R>
  provide<T>(contract: ServiceContract<T>, implementation: T): void
  use<T, R>(contract: ServiceContract<T>, call: (service: T) => Promise<R>): Promise<R | undefined>
  publish<T>(contract: EventContract<T>, payload: T, tx?: Scoped<M>): Promise<void>
  subscribe<T>(key: string, contract: EventContract<T>,
    handle: (payload: T, tx: Scoped<M>, id: string) => Promise<void>): void
  job(key: string, intervalMs: number, run: () => Promise<void>): void
}
export interface ModuleBackend {
  controllers: import('@nestjs/common').Type[]
  providers?: import('@nestjs/common').Provider[]
}

@Injectable()
export class Platform {
  readonly modules: ModuleState
  readonly extensions: ExtensionRegistry
  private readonly services: ServiceRegistry
  private readonly bus: EventBus
  private readonly jobs = new Map<string, { owner: string; interval: number; next: number; run: () => Promise<void> }>()
  private timer?: NodeJS.Timeout
  private running?: Promise<void>
  private maintenanceAt = 0
  private readonly log = new Logger('Platform')

  constructor(private readonly db: Database) {
    this.modules = new ModuleState(db)
    this.extensions = new ExtensionRegistry(this.modules)
    this.services = new ServiceRegistry(this.modules)
    this.bus = new EventBus(db, this.modules)
  }

  context<M extends Model = never>(id: string, models: readonly M[] = []): ModuleContext<M> {
    const manifest = this.modules.manifests.get(id)
    if (!manifest) throw new Error(`Неизвестный модуль: ${id}`)
    if (models.some(model => !ownership[id]?.includes(model))) throw new Error(`${id}: попытка доступа к чужой модели`)
    const makeScope = (client: Prisma.TransactionClient) =>
      Object.freeze(Object.fromEntries(models.map(model => [model, client[model]]))) as Scoped<M>
    const transactionScopes = new WeakMap<object, Prisma.TransactionClient>()
    return {
      db: makeScope(this.db),
      settings: (schema, defaults) => ({
        get: async () => {
          const row = await this.db.preference.findUnique({ where: { id: `module:${id}` } })
          return row ? schema.parse(row.value) : defaults
        },
        save: async input => {
          const value = validate(schema, input)
          await this.db.$transaction(async tx => {
            const key = `module:${id}`
            await tx.preference.upsert({ where: { id: key }, create: { id: key, value },
              update: { value, revision: { increment: 1 } } })
            await journal(tx, 'module.settings.updated', id)
          })
          return value
        },
      }),
      transaction: callback => this.db.$transaction(tx => {
        const scope = makeScope(tx)
        transactionScopes.set(scope, tx)
        return callback(scope)
      }),
      provide: (contract, implementation) => this.services.register(id, contract, implementation),
      use: (contract, call) => this.services.call(manifest, contract, call),
      publish: (contract, payload, scope) => {
        const tx = scope && transactionScopes.get(scope)
        if (scope && !tx) throw new Error('Требуется транзакция этого контекста')
        return this.bus.publish(id, contract, payload, tx)
      },
      subscribe: (key, contract, handle) => this.bus.subscribe(id, key, contract, (payload, tx, eventId) => {
        const scope = makeScope(tx)
        transactionScopes.set(scope, tx)
        return handle(payload, scope, eventId)
      }),
      job: (key, interval, run) => {
        const fullKey = `${id}:${key}`
        if (!Number.isSafeInteger(interval) || interval < 1000 || this.jobs.has(fullKey)) {
          throw new Error(`Некорректная фоновая задача: ${fullKey}`)
        }
        this.jobs.set(fullKey, { owner: id, interval, next: 0, run })
      },
    }
  }

  async ready() { await this.modules.initialize() }

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      if (!this.running) this.running = this.tick().catch(() => this.log.warn('Системная очередь недоступна'))
        .finally(() => { this.running = undefined })
    }, 1000)
    this.timer.unref()
  }
  async beforeApplicationShutdown() {
    clearInterval(this.timer)
    await this.running
  }

  private async tick() {
    await this.bus.dispatch()
    const now = Date.now()
    for (const [key, job] of this.jobs) {
      if (job.next > now || !this.modules.active(job.owner)) continue
      job.next = now + job.interval
      await this.modules.run(job.owner, job.run).catch(() => this.log.warn(`Ошибка задачи ${key}`))
    }
    if (now >= this.maintenanceAt) {
      await this.db.$transaction([
        this.db.session.deleteMany({ where: { expiresAt: { lt: new Date(now) } } }),
        this.db.loginWindow.deleteMany({ where: { expiresAt: { lt: new Date(now) } } }),
        this.db.journalEntry.deleteMany({ where: { createdAt: { lt: new Date(now - 90 * 86400000) } } }),
      ])
      this.maintenanceAt = now + 3600000
    }
  }

  async health() {
    try { await this.db.$queryRaw`SELECT 1` }
    catch { throw new ServiceUnavailableException('База данных недоступна') }
    return { status: 'ok' }
  }

  journalEntries() {
    return this.db.journalEntry.findMany({ take: 50, orderBy: { id: 'desc' } })
  }

  async diagnostics() {
    await this.health()
    const [pending, retries] = await Promise.all([
      this.db.outboxDelivery.count({ where: { done: false } }),
      this.db.outboxDelivery.count({ where: { done: false, attempts: { gt: 0 } } }),
    ])
    return { database: 'ok', pending, retries, uptime: Math.floor(process.uptime()) }
  }

  defaults = {
    menu: () => this.extensions.entries.filter(entry => entry.kind === 'menu').map(entry => {
      const hex = createHash('sha256').update(entry.key).digest('hex')
      return { id: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`,
        parent: null, label: entry.label, icon: entry.icon, kind: 'module' as const, target: entry.key, visible: true, desktop: true, mobile: true }
    }),
    widgets: () => this.extensions.entries.filter(entry => entry.kind === 'widget').map(entry => ({ key: entry.key, visible: true })),
    appearance: () => ({ theme: 'light' as const }),
    dashboard: defaultDashboard,
  }

  async preference(key: keyof typeof this.defaults) {
    const pref = await this.db.preference.findUnique({ where: { id: key } })
    return pref ? { value: pref.value, revision: pref.revision } : { value: this.defaults[key](), revision: 0 }
  }

  async savePreference(key: keyof typeof this.defaults, revision: number, input?: unknown) {
    const entries = new Set(this.extensions.entries.filter(entry => entry.kind === (key === 'menu' ? 'menu' : 'widget')).map(entry => entry.key))
    let value: Prisma.InputJsonValue
    if (key === 'menu') {
      const menu = validate(menuSchema, input === null ? this.defaults.menu() : input)
      const items = new Map(menu.map(item => [item.id, item]))
      if (items.size !== menu.length) throw new BadRequestException('Повтор идентификатора пункта')
      const unknown = menu.filter(item => item.kind === 'module' && !entries.has(item.target))
      if (unknown.length) {
        const stored = menuSchema.safeParse((await this.preference('menu')).value)
        if (!stored.success || unknown.some(item => !stored.data.some(old =>
          old.id === item.id && old.target === item.target && old.kind === 'module'))) {
          throw new BadRequestException('Пункт модуля отсутствует')
        }
      }
      for (const item of menu) {
        if (item.kind === 'external') {
          let url: URL | undefined
          try { url = new URL(item.target) } catch { /* checked below */ }
          if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
            throw new BadRequestException('Внешняя ссылка должна использовать HTTP или HTTPS')
          }
        }
        const seen = new Set([item.id])
        let parent = item.parent
        while (parent) {
          const group = items.get(parent)
          if (seen.has(parent) || !group || group.kind !== 'group' || seen.size > 4) {
            throw new BadRequestException('Проверьте вложенность групп (до 4 уровней)')
          }
          seen.add(parent)
          parent = group.parent
        }
      }
      value = menu
    } else if (key === 'widgets') {
      const widgets = validate(widgetsSchema, input)
      if (new Set(widgets.map(item => item.key)).size !== widgets.length) throw new BadRequestException('Повтор виджета')
      value = widgets.filter(item => entries.has(item.key))
    } else if (key === 'dashboard') value = validate(dashboardSchema, input)
    else value = validate(appearanceSchema, input)

    try {
      return await this.db.$transaction(async tx => {
        if (revision === 0) await tx.preference.create({ data: { id: key, value } })
        else {
          const result = await tx.preference.updateMany({ where: { id: key, revision }, data: { value, revision: { increment: 1 } } })
          if (!result.count) throw new ConflictException('Настройки изменились. Загрузите актуальную версию')
        }
        await journal(tx, 'preference.updated', key)
        return { value, revision: revision + 1 }
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Настройки изменились. Загрузите актуальную версию')
      }
      throw error
    }
  }
}

