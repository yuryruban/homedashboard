import { CanActivate, Controller, ExecutionContext, ForbiddenException, Get, HttpCode, HttpException, Inject, Injectable, NotFoundException, Post, Req, Res, SetMetadata, UnauthorizedException, Body } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { CONFIG, Database, journal, Platform, validate } from './platform'
import type { Config } from './platform'
import { hashPassword, parsePasswordHash } from '../../packages/sdk/password.cjs'

const openKey = Symbol('public')
export const Public = () => SetMetadata(openKey, true)
const token = () => randomBytes(32).toString('base64url')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const same = (first: string, second: string) => {
  const a = Buffer.from(first)
  const b = Buffer.from(second)
  return a.length === b.length && timingSafeEqual(a, b)
}
const login = z.strictObject({
  password: z.string().min(1).max(1024).refine(value => Buffer.byteLength(value) <= 1024, 'Пароль слишком длинный'),
})

export type SessionRequest = Request & { session: { id: string; csrf: string; expiresAt: Date } }
@Injectable()
export class Auth {
  private verify?: (password: string) => Promise<boolean>
  readonly cookie: string
  private readonly options: { httpOnly: true; secure: boolean; sameSite: 'strict'; path: '/' }
  constructor(@Inject(CONFIG) readonly config: Config, private readonly db: Database) {
    this.cookie = config.secure ? '__Host-dashboard' : 'dashboard-dev'
    this.options = { httpOnly: true, secure: config.secure, sameSite: 'strict', path: '/' }
  }
  async onModuleInit() {
    this.verify = parsePasswordHash(this.config.passwordHash ?? await hashPassword(this.config.password!))
  }
  async session(req: Request) {
    const value = req.headers.cookie?.split(';').map(pair => pair.trim())
      .find(pair => pair.startsWith(`${this.cookie}=`))?.slice(this.cookie.length + 1)
    if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) return
    return (await this.db.session.findFirst({ where: { id: digest(value), expiresAt: { gt: new Date() } } })) ?? undefined
  }
  async login(req: Request, res: Response, password: string) {
    const windowMs = 900000
    const bucket = Math.floor(Date.now() / windowMs)
    const expiresAt = new Date((bucket + 1) * windowMs)
    const attempts = async (id: string) => {
      const rows = await this.db.$queryRaw<{ attempts: number }[]>`
        INSERT INTO core_login_window (id, attempts, "expiresAt") VALUES (${id}, 1, ${expiresAt})
        ON CONFLICT (id) DO UPDATE SET attempts = LEAST(core_login_window.attempts + 1, 1000000)
        RETURNING attempts
      `
      return rows[0].attempts
    }
    const addressKey = digest(`client:${req.ip ?? 'unknown'}:${bucket}`)
    if (await attempts(addressKey) > this.config.loginLimit ||
        await attempts(`global:${bucket}`) > this.config.loginLimit * 4) {
      res.setHeader('Retry-After', Math.max(1, Math.ceil((+expiresAt - Date.now()) / 1000)))
      throw new HttpException('Слишком много попыток входа', 429)
    }
    if (!await this.verify!(password)) throw new UnauthorizedException('Неверный пароль')

    const value = token()
    const csrf = token()
    const maxAge = this.config.hours * 3600000
    const sessionExpiry = new Date(Date.now() + maxAge)
    const previous = await this.session(req)
    await this.db.$transaction(async tx => {
      if (previous) await tx.session.deleteMany({ where: { id: previous.id } })
      await tx.session.create({ data: { id: digest(value), csrf, expiresAt: sessionExpiry } })
      await journal(tx, 'auth.login', 'dashboard')
    })
    res.cookie(this.cookie, value, { ...this.options, maxAge })
    return { csrf, expiresAt: sessionExpiry }
  }

  async logout(session: SessionRequest['session'], res: Response) {
    await this.db.$transaction(async tx => {
      await tx.session.deleteMany({ where: { id: session.id } })
      await journal(tx, 'auth.logout', 'dashboard')
    })
    res.clearCookie(this.cookie, this.options)
  }
}

@Injectable()
export class SecurityGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: Auth, private readonly platform: Platform) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<SessionRequest>()
    const writing = !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
    const origin = req.headers.origin
    const localHost = origin && this.auth.config.localOrigins.get(origin)
    const trustedOrigin = origin === this.auth.config.origin || (localHost && localHost === req.get('host'))
    if (writing && (!trustedOrigin || !req.is('application/json'))) {
      throw new ForbiddenException('Требуется JSON-запрос с доверенного origin')
    }
    if (this.reflector.getAllAndOverride(openKey, [context.getHandler(), context.getClass()])) return true
    const session = await this.auth.session(req)
    if (!session) throw new UnauthorizedException('Требуется вход')
    if (writing && (typeof req.headers['x-csrf-token'] !== 'string' || !same(session.csrf, req.headers['x-csrf-token']))) {
      throw new ForbiddenException('Некорректный CSRF-токен')
    }
    const module = /^\/api\/modules\/([^/]+)(?:\/|$)/i.exec(req.path)
    if (module && !this.platform.modules.active(module[1].toLowerCase())) throw new NotFoundException('Модуль отключен')
    req.session = session
    return true
  }
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: Auth) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Создать сессию' })
  @ApiBody({ schema: { type: 'object', required: ['password'], properties: { password: { type: 'string', format: 'password' } } } })
  signIn(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.auth.login(req, res, validate(login, body).password)
  }

  @Get('session')
  @ApiCookieAuth('session')
  session(@Req() req: SessionRequest) {
    return { csrf: req.session.csrf, expiresAt: req.session.expiresAt }
  }

  @Post('logout')
  @HttpCode(204)
  @ApiCookieAuth('session')
  logout(@Req() req: SessionRequest, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(req.session, res)
  }
}
