import { Controller, Get, Injectable } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { Platform } from '../../../core/backend/platform'
import type { ModuleBackend } from '../../../core/backend/platform'
import { settings, summaryService } from '../contracts'
import { ItemRepository } from './repository'

const id = '__MODULE_ID__'

@Injectable()
class Summary {
  private readonly module
  private readonly repo
  private readonly preferences
  constructor(private readonly platform: Platform) {
    this.module = platform.context(id, ['__DELEGATE__Item'])
    this.repo = new ItemRepository(this.module.db)
    this.preferences = this.module.settings(settings, { showSummary: true })
  }
  onModuleInit() {
    this.module.provide(summaryService, { summary: () => this.summary() })
  }
  summary() {
    return this.platform.modules.run(id, async () => ({
      count: (await this.preferences.get()).showSummary ? await this.repo.count() : 0,
    }))
  }
}

@ApiTags(id)
@ApiCookieAuth('session')
@Controller('modules/__MODULE_ID__')
class SummaryController {
  constructor(private readonly service: Summary) {}
  @Get('summary') summary() { return this.service.summary() }
}

export const backend: ModuleBackend = { controllers: [SummaryController], providers: [Summary] }
