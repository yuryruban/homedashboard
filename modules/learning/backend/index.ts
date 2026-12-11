import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { validate } from '../../../core/backend/platform'
import type { ModuleBackend } from '../../../core/backend/platform'
import { calendarRange } from '../../../packages/sdk/calendar'
import { answerInput, cardInput, deckInput, deckSettings, identifier, importInput, moveInput, planInput, studyInput, timeZone, zoneQuery } from '../contracts'
import { LearningService } from './learning-service'

@ApiTags('learning')
@ApiCookieAuth('session')
@Controller('modules/learning')
class LearningController {
  constructor(private readonly learning: LearningService) {}

  @Get('preferences') preferences() { return this.learning.getPreferences() }
  @Put('preferences') configure(@Body() body: unknown) { return this.learning.savePreferences(body) }
  @Get('calendar') calendar(@Query('from') from: unknown, @Query('to') to: unknown, @Query('zone') zone: unknown) {
    return this.learning.calendar(validate(calendarRange, { from, to }), validate(timeZone.optional(), zone))
  }
  @Post('plans') plan(@Body() body: unknown) {
    const { deckId, day } = validate(planInput, body)
    return this.learning.plan(deckId, day)
  }

  @Get('decks') list(@Query() query: unknown) { return this.learning.list(validate(zoneQuery, query).zone) }
  @Delete('decks') @HttpCode(204) clearCatalog() {
    return this.learning.write(null, false, repo => repo.clearCatalog())
  }
  @Get('decks/:deck') detail(@Param('deck') deck: string, @Query() query: unknown) {
    return this.learning.detail(validate(identifier, deck), validate(zoneQuery, query).zone)
  }
  @Post('decks') create(@Body() body: unknown) {
    const input = validate(deckInput, body)
    return this.learning.write(null, false, repo => repo.create(input))
  }
  @Put('decks/:deck') update(@Param('deck') deck: string, @Body() body: unknown) {
    const id = validate(identifier, deck)
    const input = validate(deckInput, body)
    return this.learning.write(id, true, repo => repo.edit(id, input))
  }
  @Delete('decks/:deck') @HttpCode(204) remove(@Param('deck') deck: string) {
    const id = validate(identifier, deck)
    return this.learning.write(id, false, repo => repo.remove(id))
  }
  @Post('decks/:deck/duplicate') duplicate(@Param('deck') deck: string) {
    return this.learning.duplicate(validate(identifier, deck))
  }
  @Put('decks/:deck/settings') @HttpCode(204) settings(@Param('deck') deck: string, @Body() body: unknown) {
    const id = validate(identifier, deck)
    const input = validate(deckSettings, body)
    return this.learning.write(id, true, repo => repo.configure(id, input))
  }

  @Post('decks/:deck/cards') add(@Param('deck') deck: string, @Body() body: unknown) {
    const id = validate(identifier, deck)
    const input = validate(cardInput, body)
    return this.learning.write(id, true, repo => repo.add(id, input))
  }
  @Delete('decks/:deck/cards') @HttpCode(204) clearCards(@Param('deck') deck: string) {
    const id = validate(identifier, deck)
    return this.learning.write(id, true, repo => repo.clearCards(id))
  }
  @Put('decks/:deck/cards/:card') @HttpCode(204) editCard(@Param('deck') deck: string, @Param('card') card: string, @Body() body: unknown) {
    const id = validate(identifier, deck)
    const cardId = validate(identifier, card)
    const input = validate(cardInput, body)
    return this.learning.write(id, true, repo => repo.editCard(id, cardId, input))
  }
  @Delete('decks/:deck/cards/:card') @HttpCode(204) removeCard(@Param('deck') deck: string, @Param('card') card: string) {
    const id = validate(identifier, deck)
    const cardId = validate(identifier, card)
    return this.learning.write(id, true, repo => repo.removeCard(id, cardId))
  }
  @Put('decks/:deck/cards/:card/move') @HttpCode(204) move(@Param('deck') deck: string, @Param('card') card: string, @Body() body: unknown) {
    const id = validate(identifier, deck)
    const cardId = validate(identifier, card)
    const { targetId } = validate(moveInput, body)
    return this.learning.write(id, true, repo => repo.move(id, cardId, targetId))
  }
  @Post('decks/:deck/import') importCards(@Param('deck') deck: string, @Body() body: unknown) {
    return this.learning.importCards(validate(identifier, deck), validate(importInput, body).cards)
  }

  @Post('decks/:deck/study') start(@Param('deck') deck: string, @Body() body: unknown) {
    return this.learning.start(validate(identifier, deck), validate(studyInput, body))
  }
  @Get('decks/:deck/flash/:session') flash(@Param('deck') deck: string, @Param('session') session: string) {
    return this.learning.flash(validate(identifier, deck), validate(identifier, session))
  }
  @Put('decks/:deck/flash/:session') @HttpCode(204) completeFlash(@Param('deck') deck: string, @Param('session') session: string) {
    return this.learning.completeFlash(validate(identifier, deck), validate(identifier, session))
  }
  @Get('decks/:deck/sessions/:session') session(@Param('deck') deck: string, @Param('session') session: string) {
    return this.learning.session(validate(identifier, deck), validate(identifier, session))
  }
  @Delete('decks/:deck/sessions/:session') @HttpCode(204) abandon(@Param('deck') deck: string, @Param('session') session: string) {
    const id = validate(identifier, deck)
    const sessionId = validate(identifier, session)
    return this.learning.write(id, false, repo => repo.abandon(sessionId, id))
  }
  @Post('decks/:deck/sessions/:session/answers') answer(@Param('deck') deck: string, @Param('session') session: string, @Body() body: unknown) {
    return this.learning.answer(validate(identifier, deck), validate(identifier, session), validate(answerInput, body))
  }
  @Get('decks/:deck/statistics') statistics(@Param('deck') deck: string, @Query() query: unknown) {
    return this.learning.statistics(validate(identifier, deck), validate(zoneQuery, query).zone)
  }
  @Get('decks/:deck/cards/:card/history') history(@Param('deck') deck: string, @Param('card') card: string) {
    return this.learning.history(validate(identifier, deck), validate(identifier, card))
  }
}

export const backend: ModuleBackend = { controllers: [LearningController], providers: [LearningService] }
