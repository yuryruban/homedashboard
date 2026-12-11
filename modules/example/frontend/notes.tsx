import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App, Button, Card, Empty, Flex, Form, Input, List, Select, Popconfirm, Typography } from 'antd'
import { DeleteOutlined, EditOutlined, FileTextOutlined, PlusOutlined } from '@ant-design/icons'
import { useSearchParams } from 'react-router-dom'
import { EmptyState, Failure, Loading, Page } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import type { DashboardFormProps } from '../../../packages/ui/runtime'
import { DashboardDialog } from '../../../packages/ui/DashboardDialog'
import type { Note, NoteInput, NoteSettings } from '../contracts'

const endpoint = 'modules/example/notes'
const moduleKey = ['module', 'example']
const cached = [...moduleKey, 'notes']
const pageSize = 20
const date = (value: string) => new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' }).format(new Date(value))

export function NoteEditor({ note, calendarDay, close, onSaved }: { note?: Note; calendarDay?: string; close(): void; onSaved?: () => void }) {
  const runtime = useRuntime()
  const client = useQueryClient()
  const { message } = App.useApp()
  const mutate = useMutation({
    mutationFn: (value: NoteInput) => note
      ? runtime.request(`${endpoint}/${note.id}`, 'PUT', value) : runtime.request(endpoint, 'POST', value),
    onSuccess: () => { void client.invalidateQueries({ queryKey: moduleKey }); onSaved?.(); close(); message.success('Заметка сохранена') },
  })
  return <DashboardDialog title={note ? 'Редактирование заметки' : 'Новая заметка'} close={close} busy={mutate.isPending}>
    <Form<NoteInput> initialValues={{ title: note?.title, body: note?.body, calendarDay: note?.calendarDay ?? calendarDay }}
      layout="vertical" onFinish={value => mutate.mutate({ title: value.title, body: value.body ?? '', calendarDay: value.calendarDay || null })}>
      <Form.Item label="Название" name="title" rules={[{ required: true, whitespace: true, message: 'Введите название' }]}><Input maxLength={120} /></Form.Item>
      <Form.Item label="Текст" name="body"><Input.TextArea rows={4} maxLength={5000} /></Form.Item>
      <Form.Item label="Дата в календаре" name="calendarDay"><Input type="date" /></Form.Item>
      {mutate.error && <Failure error={mutate.error} />}
      <Button block htmlType="submit" type="primary" loading={mutate.isPending}>Сохранить</Button>
    </Form>
  </DashboardDialog>
}

export function QuickNote({ date, close }: DashboardFormProps) {
  return <NoteEditor calendarDay={date} close={close} />
}

export function NotesPage() {
  const runtime = useRuntime()
  const client = useQueryClient()
  const { message } = App.useApp()
  const [params, setParams] = useSearchParams()
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState<Note | 'new' | null>(null)
  const notes = useQuery({
    queryKey: [...cached, 'page', page],
    queryFn: () => runtime.request<Note[]>(`${endpoint}?limit=${pageSize + 1}&offset=${page * pageSize}`),
  })
  const selectedId = params.get('note')
  const selected = useQuery({
    queryKey: [...cached, selectedId], enabled: !!selectedId,
    queryFn: () => runtime.request<Note>(`${endpoint}/${encodeURIComponent(selectedId!)}`),
  })
  const close = () => { setEditing(null); setParams({}, { replace: true }) }
  useEffect(() => {
    if (params.get('action') === 'new-note') setEditing('new')
    else if (selected.data) setEditing(selected.data)
  }, [params, selected.data])
  const remove = useMutation({
    mutationFn: (id: string) => runtime.request(`${endpoint}/${id}`, 'DELETE'),
    onSuccess: () => { void client.invalidateQueries({ queryKey: moduleKey }); message.success('Заметка удалена') },
    onError: error => message.error(error.message),
  })
  const add = () => setEditing('new')
  return <Page title="Заметки" description="Личные заметки и быстрые наброски."
    actions={<Button type="primary" icon={<PlusOutlined />} onClick={add}>Новая заметка</Button>}>
    {selected.error && <Failure error={selected.error} />}
    {notes.isPending ? <Loading /> : notes.error ? <Failure error={notes.error} retry={() => void notes.refetch()} />
      : notes.data.length ? <Card><List dataSource={notes.data.slice(0, pageSize)} renderItem={note => (
      <List.Item actions={[
        <Button key="edit" type="text" aria-label="Изменить заметку" icon={<EditOutlined />} onClick={() => setEditing(note)} />,
        <Popconfirm key="delete" title="Удалить заметку?" onConfirm={() => remove.mutateAsync(note.id)}>
          <Button danger type="text" aria-label="Удалить заметку" icon={<DeleteOutlined />} />
        </Popconfirm>,
      ]}><List.Item.Meta title={note.title} description={<>
        {note.body && <div className="note-body">{note.body}</div>}<small>{date(note.updatedAt)}</small>
      </>} /></List.Item>)} /></Card>
      : <EmptyState text={page ? 'На странице нет заметок' : 'Пока нет заметок'} action={<Button onClick={add}>Создать заметку</Button>} />}
    {(page > 0 || (notes.data?.length ?? 0) > pageSize) && <Flex gap={8} justify="end" style={{ marginTop: 12 }}>
      <Button disabled={page === 0} onClick={() => setPage(page - 1)}>Назад</Button>
      <Button disabled={(notes.data?.length ?? 0) <= pageSize} onClick={() => setPage(page + 1)}>Далее</Button>
    </Flex>}
    {editing && <NoteEditor key={editing === 'new' ? 'new' : editing.id} note={editing === 'new' ? undefined : editing}
      close={close} onSaved={() => setPage(0)} />}
  </Page>
}

export function RecentNotes() {
  const runtime = useRuntime()
  const result = useQuery({
    queryKey: [...cached, 'overview'],
    queryFn: () => runtime.request<{ count: number; notes: Note[] }>(`${endpoint}/overview`),
  })
  if (result.isPending) return <Loading />
  if (result.error) return <Failure error={result.error} retry={() => void result.refetch()} />
  if (!result.data.count) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Пока нет заметок" />
  return <List dataSource={result.data.notes} renderItem={note => <List.Item>
    <Flex gap={10} align="center"><FileTextOutlined /><Typography.Text>{note.title}</Typography.Text></Flex>
    <Typography.Text type="secondary">{date(note.updatedAt)}</Typography.Text>
  </List.Item>} />
}

export function NotesSettings() {
  const runtime = useRuntime()
  const client = useQueryClient()
  const { message } = App.useApp()
  const queryKey = [...cached, 'preferences']
  const path = `${endpoint}/preferences`
  const prefs = useQuery({ queryKey, queryFn: () => runtime.request<NoteSettings>(path) })
  const save = useMutation({
    mutationFn: (recentLimit: number) => runtime.request<NoteSettings>(path, 'PUT', { recentLimit }),
    onSuccess: value => {
      client.setQueryData(queryKey, value)
      void client.invalidateQueries({ queryKey: [...cached, 'overview'] })
      message.success('Настройки заметок сохранены')
    },
  })
  return <Page title="Настройки заметок">
    <Card>
      {prefs.isPending ? <Loading /> : prefs.error ? <Failure error={prefs.error} retry={() => void prefs.refetch()} /> :
        <Flex gap={10} wrap align="center">
          <Typography.Text>Заметок в виджете</Typography.Text>
          <Select aria-label="Заметок в виджете" value={prefs.data.recentLimit} disabled={save.isPending}
            options={Array.from({ length: 10 }, (_, i) => ({ label: i + 1, value: i + 1 }))}
            onChange={limit => save.mutate(limit)} />
        </Flex>}
      {save.error && <Failure error={save.error} />}
    </Card>
  </Page>
}
