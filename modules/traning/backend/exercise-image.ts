import { BadRequestException } from '@nestjs/common'

export async function licensedImage(source: string) {
  const url = new URL(source)
  const allowed = url.origin === 'https://upload.wikimedia.org' && url.pathname.startsWith('/wikipedia/commons/') ||
    url.origin === 'https://wger.de' && url.pathname.startsWith('/media/exercise-images/')
  if (!allowed || url.username || url.password) throw new BadRequestException('URL должен вести на изображение Wikimedia Commons или Wger')
  let response: Response
  try {
    response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'User-Agent': 'Personal Dashboard exercise catalog/1.0' } })
  } catch { throw new BadRequestException('Не удалось прочитать источник изображения') }
  const contentType = response.headers.get('content-type')?.split(';')[0]
  if (!response.ok || !response.body || !['image/jpeg', 'image/png', 'image/webp'].includes(contentType ?? '')) {
    await response.body?.cancel().catch(() => undefined)
    throw new BadRequestException('Источник должен вернуть JPEG, PNG или WebP')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 4_000_000) throw new BadRequestException('Изображение по URL больше 4 МБ')
      chunks.push(value)
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    if (error instanceof BadRequestException) throw error
    throw new BadRequestException('Загрузка прервана')
  }
  const bytes = Buffer.concat(chunks)
  const valid = contentType === 'image/jpeg' ? bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    : contentType === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
  if (!valid) throw new BadRequestException('Формат файла не соответствует изображению')
  return { image: 'data:' + contentType + ';base64,' + bytes.toString('base64') }
}
