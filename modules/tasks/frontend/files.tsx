import { useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App, Button, Flex, List, Popconfirm, Typography } from 'antd'
import { DeleteOutlined, DownloadOutlined, PaperClipOutlined } from '@ant-design/icons'
import { useRuntime } from '../../../packages/ui/runtime'
import type { Attachment, Task } from '../contracts'
import { cache, endpoint } from './api'

const chunkSize = 22 * 1024
const types: Record<string, string> = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.txt': 'text/plain',
}
function mimeType(file: File) {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  const mime = file.type || types[extension]
  if (!Object.values(types).includes(mime)) throw new Error('Выберите файл PDF, PNG, JPEG или TXT')
  return mime
}

export function Files({ task }: { task: Task }) {
  const input = useRef<HTMLInputElement>(null)
  const runtime = useRuntime()
  const client = useQueryClient()
  const { message } = App.useApp()
  const path = `${endpoint}/${task.id}/attachments`
  const error = (error: Error) => message.error(error.message)
  const refresh = () => client.invalidateQueries({ queryKey: cache })
  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (!file.size || file.size > 1024 * 1024) throw new Error('Допустимый размер файла от 1 байта до 1 МБ')
      const attachment = await runtime.request<Attachment>(path, 'POST', { name: file.name, mime: mimeType(file), size: file.size })
      try {
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          const bytes = new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer())
          const data = btoa(String.fromCharCode(...bytes))
          await runtime.request(`${path}/${attachment.id}`, 'PUT', { offset, data })
        }
      } catch (error) {
        await runtime.request(`${path}/${attachment.id}`, 'DELETE').catch(() => undefined)
        throw error
      }
    },
    onSuccess: refresh, onError: error,
  })
  const remove = useMutation({
    mutationFn: (id: string) => runtime.request(`${path}/${id}`, 'DELETE'),
    onSuccess: refresh, onError: error,
  })
  const download = useMutation({
    mutationFn: async (id: string) => {
      const file = await runtime.request<Attachment & { data: string }>(`${path}/${id}`)
      const content = Uint8Array.from(atob(file.data), byte => byte.charCodeAt(0))
      const url = URL.createObjectURL(new Blob([content], { type: file.mime }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = file.name
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
    onError: error,
  })
  return <Flex vertical gap={8}>
    <input ref={input} type="file" accept={Object.keys(types).join(',')} hidden onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (file) upload.mutate(file)
    }} />
    {task.attachments.length > 0 && <List size="small" dataSource={task.attachments} renderItem={file => <List.Item>
      <Flex align="center" gap={8} justify="space-between" style={{ width: '100%', minWidth: 0 }}>
        <Button type="link" className="tasks-file-name" onClick={() => download.mutate(file.id)}
          icon={<DownloadOutlined />} loading={download.isPending && download.variables === file.id}>{file.name}</Button>
        <Popconfirm title="Удалить вложение?" onConfirm={() => remove.mutateAsync(file.id)}>
          <Button type="text" danger aria-label={`Удалить ${file.name}`} icon={<DeleteOutlined />} />
        </Popconfirm>
      </Flex>
    </List.Item>} />}
    <Flex align="center" gap={8} wrap>
      <Button icon={<PaperClipOutlined />} loading={upload.isPending} disabled={task.attachments.length >= 10}
        onClick={() => input.current?.click()}>Добавить файл</Button>
      <Typography.Text type="secondary">PDF, PNG, JPEG, TXT · до 1 МБ</Typography.Text>
    </Flex>
  </Flex>
}
