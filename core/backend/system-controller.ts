import { Body, Controller, Get, Header, Param, Put } from '@nestjs/common'
import { ApiBody, ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'
import type { OpenAPIObject } from '@nestjs/swagger'
import { Public } from './auth'
import { Platform, validate } from './platform'
import { CORE_VERSION, moduleId } from '../../packages/sdk'

export const OPENAPI = { document: undefined as OpenAPIObject | undefined }
const toggle = z.strictObject({ enabled: z.boolean() })
const preference = z.strictObject({ revision: z.number().int().min(0), value: z.unknown() })
const preferenceKey = z.enum(['menu', 'widgets', 'appearance', 'dashboard'])

@Controller('health')
@ApiTags('health')
export class HealthController {
  constructor(private readonly platform: Platform) {}
  @Public()
  @Get()
  health() { return this.platform.health() }
}

@Controller('system')
@ApiTags('system')
@ApiCookieAuth('session')
export class SystemController {
  constructor(private readonly platform: Platform) {}

  @Get('catalog')
  catalog() {
    return { version: CORE_VERSION, modules: this.platform.modules.list(),
      extensions: this.platform.extensions.active(), installed: this.platform.extensions.entries }
  }
  @Put('modules/:id')
  @ApiParam({ name: 'id', description: 'Идентификатор установленного функционального модуля' })
  @ApiBody({ schema: { type: 'object', required: ['enabled'], properties: { enabled: { type: 'boolean' } } } })
  async toggle(@Param('id') id: string, @Body() body: unknown) {
    await this.platform.modules.change(validate(moduleId, id), validate(toggle, body).enabled)
    return this.catalog()
  }
  @Get('preferences/:key')
  @ApiParam({ name: 'key', enum: preferenceKey.options })
  preference(@Param('key') key: string) { return this.platform.preference(validate(preferenceKey, key)) }
  @Put('preferences/:key')
  @ApiParam({ name: 'key', enum: preferenceKey.options })
  @ApiBody({ schema: { type: 'object', required: ['revision', 'value'], properties: {
    revision: { type: 'integer', minimum: 0 },
    value: { nullable: true, description: 'Массив меню или виджетов, объект темы либо null для сброса меню' },
  } } })
  save(@Param('key') key: string, @Body() body: unknown) {
    const data = validate(preference, body)
    return this.platform.savePreference(validate(preferenceKey, key), data.revision, data.value)
  }
  @Get('diagnostics')
  diagnostics() { return this.platform.diagnostics() }
  @Get('journal')
  journal() { return this.platform.journalEntries() }
  @Get('openapi.json')
  @Header('Content-Type', 'application/json')
  openapi() { return OPENAPI.document }
}
