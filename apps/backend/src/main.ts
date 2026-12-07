import 'reflect-metadata'
import { resolve } from 'node:path'
import { config as loadEnv } from 'dotenv'
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger, Module } from '@nestjs/common'
import { APP_GUARD, NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { NestExpressApplication } from '@nestjs/platform-express'
import express, { Request, Response } from 'express'
import helmet from 'helmet'
import { Auth, AuthController, SecurityGuard } from '../../../core/backend/auth'
import { CONFIG, config, Database, Platform } from '../../../core/backend/platform'
import type { ModuleBackend } from '../../../core/backend/platform'
import { moduleBackends } from '../../../core/generated/backend'
import { HealthController, OPENAPI, SystemController } from '../../../core/backend/system-controller'

loadEnv({ path: resolve(__dirname, '../../../../../../.env'), quiet: true })
const log = new Logger('Dashboard')

@Catch()
class Errors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>()
    if (response.headersSent) return
    if (error instanceof HttpException) {
      const payload = error.getResponse()
      response.status(error.getStatus()).json(typeof payload === 'string' ? { message: payload } : payload)
      return
    }
    log.error('Ошибка обработки запроса')
    response.status(500).json({ message: 'Внутренняя ошибка' })
  }
}

const functionalBackends: ModuleBackend[] = Object.values(moduleBackends)

@Module({
  controllers: [AuthController, HealthController, SystemController, ...functionalBackends.flatMap(module => module.controllers)],
  providers: [
    { provide: CONFIG, useFactory: config }, Database, Platform, Auth,
    { provide: APP_GUARD, useClass: SecurityGuard },
    ...functionalBackends.flatMap(module => module.providers ?? []),
  ],
})
class AppModule {}

async function start() {
  const cfg = config()
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false, abortOnError: false, logger: ['warn', 'error'],
  })
  app.disable('x-powered-by')
  if (cfg.trustedProxy) app.set('trust proxy', 2)
  app.use(helmet({ strictTransportSecurity: cfg.secure ? undefined : false }))
  app.use((_req: Request, res: Response, next: express.NextFunction) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })
  const parseJson = express.json({ limit: '32kb' })
  app.use((req: Request, res: Response, next: express.NextFunction) => {
    parseJson(req, res, error => {
      if (!error) { next(); return }
      const status = error.status === 413 ? 413 : 400
      res.status(status).json({ message: status === 413 ? 'Запрос слишком большой' : 'Некорректный JSON' })
    })
  })
  app.useGlobalFilters(new Errors())
  app.setGlobalPrefix('api')
  const opts = new DocumentBuilder().setTitle('Personal Dashboard API').setVersion('1.0.0')
    .addCookieAuth(app.get(Auth).cookie, { type: 'apiKey', in: 'cookie' }, 'session').build()
  OPENAPI.document = SwaggerModule.createDocument(app, opts)
  for (const path of Object.values(OPENAPI.document.paths)) {
    for (const method of ['post', 'put', 'patch', 'delete'] as const) {
      const operation = path?.[method]
      if (!operation) continue
      operation.parameters ??= []
      operation.parameters.push({ name: 'Origin', in: 'header', required: true, schema: { type: 'string' } })
      if (operation.security?.length) {
        operation.parameters.push({ name: 'X-CSRF-Token', in: 'header', required: true, schema: { type: 'string' } })
      }
    }
  }
  await app.get(Platform).ready()
  app.enableShutdownHooks()
  await app.listen(cfg.port, cfg.host)
  log.warn(`Сервер готов, порт ${cfg.port}`)
}
start().catch(error => {
  // Configuration errors are fixed messages. Infrastructure exceptions may include credentials.
  log.error(error instanceof Error && /^(APP_ORIGIN|Production|Задайте|Некорректный|Параметры)/.test(error.message)
    ? error.message : 'Не удалось запустить сервер. Проверьте конфигурацию, БД и миграции.')
  process.exit(1)
})
