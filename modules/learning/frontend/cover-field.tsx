import { useRef, useState } from 'react'
import { Button, Flex, Typography } from 'antd'

export function CoverField({ value, onChange, onBusy }: { value?: string | null; onChange?: (value: string | null) => void; onBusy: (busy: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <Flex vertical gap={8}>
    {value && <img className="learning-custom-cover" src={value} alt="Предпросмотр обложки" />}
    <Flex gap={8} wrap>
      <Button loading={busy} onClick={() => input.current?.click()}>{value ? 'Заменить изображение' : 'Выбрать изображение'}</Button>
      {value && <Button disabled={busy} onClick={() => { setError(''); onChange?.(null) }}>Убрать изображение</Button>}
    </Flex>
    <input ref={input} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={async event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (!file) return
      setError('')
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
        setError('Выберите JPEG, PNG или WebP размером до 12 МБ.')
        return
      }
      setBusy(true)
      onBusy(true)
      try {
        const bitmap = await createImageBitmap(file)
        try {
          const canvas = document.createElement('canvas')
          const scale = Math.min(1, 360 / Math.max(bitmap.width, bitmap.height))
          canvas.width = Math.max(1, Math.round(bitmap.width * scale))
          canvas.height = Math.max(1, Math.round(bitmap.height * scale))
          const ctx = canvas.getContext('2d')
          if (!ctx) throw new Error()
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
          for (const quality of [0.82, 0.65, 0.45, 0.28, 0.1]) {
            const encoded = canvas.toDataURL('image/webp', quality)
            if (encoded.startsWith('data:image/webp;') && encoded.length <= 24000) {
              onChange?.(encoded)
              return
            }
          }
          setError('Не удалось сжать обложку. Выберите изображение меньшего размера.')
        } finally { bitmap.close() }
      } catch { setError('Не удалось открыть изображение.') }
      finally { setBusy(false); onBusy(false) }
    }} />
    {error && <Typography.Text type="danger" role="alert">{error}</Typography.Text>}
  </Flex>
}
