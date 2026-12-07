import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { z } from 'zod'
import { Tasks } from './tasks'

export const fileLimit = 1024 * 1024
export const chunkLimit = 22 * 1024
export const fileTypes = ['application/pdf', 'image/png', 'image/jpeg', 'text/plain'] as const
export const uploadInput = z.strictObject({
  name: z.string().trim().min(1).max(180).regex(/^[^/\\\p{Cc}]+$/u),
  mime: z.enum(fileTypes),
  size: z.number().int().min(1).max(fileLimit),
})
export const chunkInput = z.strictObject({
  offset: z.number().int().min(0).max(fileLimit - 1),
  data: z.base64().min(4).max(Math.ceil(chunkLimit / 3) * 4),
})

export function validContent(bytes: Uint8Array, mime: string) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (mime === 'application/pdf') return buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))
  if (mime === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  if (mime === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
  if (mime !== 'text/plain') return false
  try { return !new TextDecoder('utf-8', { fatal: true }).decode(buffer).includes('\0') }
  catch { return false }
}

@Injectable()
export class Attachments {
  constructor(private readonly tasks: Tasks) {}

  start(taskId: string, input: z.infer<typeof uploadInput>) {
    return this.tasks.write(async repo => {
      if (!await repo.record(taskId)) throw new NotFoundException('Задача не найдена')
      if (await repo.attachmentCount(taskId) >= 10) {
        throw new BadRequestException('К задаче можно добавить до 10 файлов')
      }
      return repo.beginAttachment(taskId, input)
    })
  }

  chunk(taskId: string, id: string, input: z.infer<typeof chunkInput>) {
    return this.tasks.write(async (repo, tx) => {
      const file = await repo.attachment(taskId, id)
      if (!file) throw new NotFoundException('Вложение не найдено')
      const bytes = Buffer.from(input.data, 'base64')
      if (!bytes.length || bytes.length > chunkLimit || bytes.toString('base64') !== input.data) {
        throw new BadRequestException('Некорректный блок файла')
      }
      const end = input.offset + bytes.length
      const received = file.content.length
      if (end <= received && bytes.equals(file.content.subarray(input.offset, end))) {
        return { received, complete: file.complete }
      }
      if (file.complete || input.offset !== received || end > file.size) {
        throw new ConflictException('Блок не совпадает с ожидаемой частью файла')
      }
      const content = Buffer.concat([file.content, bytes])
      const complete = end === file.size
      if (complete && !validContent(content, file.mime)) throw new BadRequestException('Содержимое файла не соответствует типу')
      await repo.appendAttachment(id, content, complete)
      if (complete) await this.tasks.attachmentChanged(repo, taskId, tx)
      return { received: end, complete }
    })
  }

  get(taskId: string, id: string) {
    return this.tasks.read(async repo => {
      const file = await repo.attachment(taskId, id, true)
      if (!file) throw new NotFoundException('Вложение не найдено')
      const { name, mime, size, content } = file
      return { id, name, mime, size, data: Buffer.from(content).toString('base64') }
    })
  }

  delete(taskId: string, id: string) {
    return this.tasks.write(async (repo, tx) => {
      const file = await repo.attachment(taskId, id)
      if (!file) throw new NotFoundException('Вложение не найдено')
      await repo.deleteAttachment(id)
      if (file.complete) await this.tasks.attachmentChanged(repo, taskId, tx)
    })
  }
}
