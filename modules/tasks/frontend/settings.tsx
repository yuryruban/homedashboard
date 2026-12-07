import { useState } from 'react'
import { Alert, App, Button, Card, Checkbox, Flex, Input, InputNumber, Select, Tabs, Typography } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, PlusOutlined } from '@ant-design/icons'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Failure, Icon, Loading, Page } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import { icons } from '../../../packages/sdk/identity'
import { standardStatuses } from '../constants'
import type { Preferences, TaskSettings } from '../contracts'
import { cache, endpoint, preferencesKey, taskPath, usePreferences } from './api'
import { groupNames, modeNames, options, priorityOptions, sortNames, viewNames, weekdayOptions } from './labels'
import './tasks.css'

type TaxonomyKey = 'statuses' | 'lists' | 'tags'
type TaxonomyItem = TaskSettings['lists'][number] | TaskSettings['statuses'][number]
const texts: Record<TaxonomyKey, { singular: string; plural: string; add: string }> = {
  statuses: { singular: 'статуса', plural: 'Статусы', add: 'Добавить статус' },
  lists: { singular: 'списка', plural: 'Списки', add: 'Добавить список' },
  tags: { singular: 'тега', plural: 'Теги', add: 'Добавить тег' },
}
const iconOptions = icons.map(value => ({ value, label: <Icon name={value} /> }))

function Taxonomy({ kind, items, change }: { kind: TaxonomyKey; items: TaxonomyItem[]; change: (items: TaxonomyItem[]) => void }) {
  const text = texts[kind]
  const edit = (index: number, value: Partial<TaxonomyItem>) => change(items.map((item, i) => i === index ? { ...item, ...value } : item))
  function reorder(index: number, step: number) {
    const next = [...items]
    const item = next[index]
    next[index] = next[index + step]
    next[index + step] = item
    change(next)
  }
  return <Flex vertical gap={12}>
    {items.map((item, index) => {
      const standard = standardStatuses.some(status => item.id === status)
      return <div className="tasks-taxonomy-row" key={item.id}>
        <Input value={item.name} aria-label={`Название ${text.singular} ${index + 1}`} placeholder="Название" maxLength={80}
          onChange={event => edit(index, { name: event.target.value })} />
        <Flex align="center" gap={4} wrap>
          <input type="color" aria-label={`Цвет ${item.name}`} value={item.color} onChange={event => edit(index, { color: event.target.value })} />
          {'icon' in item && <Select aria-label={`Иконка ${item.name}`} value={item.icon} options={iconOptions}
            onChange={icon => edit(index, { icon })} />}
          <Button aria-label={`Поднять ${item.name}`} icon={<ArrowUpOutlined />} disabled={index === 0} onClick={() => reorder(index, -1)} />
          <Button aria-label={`Опустить ${item.name}`} icon={<ArrowDownOutlined />} disabled={index === items.length - 1} onClick={() => reorder(index, 1)} />
        </Flex>
        <Checkbox disabled={standard} checked={item.archived} onChange={event => edit(index, { archived: event.target.checked })}>В архиве</Checkbox>
      </div>
    })}
    <div><Button icon={<PlusOutlined />} disabled={items.length >= (kind === 'statuses' ? 40 : 100)} onClick={() => {
      const item = { id: crypto.randomUUID(), name: '', color: '#637083', archived: false }
      change([...items, kind === 'lists' ? { ...item, icon: 'folder' } : item])
    }}>{text.add}</Button></div>
  </Flex>
}

function SettingsForm({ preferences }: { preferences: Preferences }) {
  const [draft, setDraft] = useState(preferences.settings)
  const runtime = useRuntime()
  const client = useQueryClient()
  const { message } = App.useApp()
  const save = useMutation({
    mutationFn: (settings: TaskSettings) => runtime.request<Preferences>(endpoint + '/preferences', 'PUT', settings),
    onSuccess: result => {
      setDraft(result.settings)
      client.setQueryData(preferencesKey, result)
      void client.invalidateQueries({ queryKey: cache })
      message.success('Настройки сохранены')
    },
  })
  const set = <K extends keyof TaskSettings>(key: K, value: TaskSettings[K]) => setDraft(current => ({ ...current, [key]: value }))
  const defaultStatuses = draft.statuses.filter(item => !item.archived && item.id !== 'done' && item.id !== 'cancelled')
  const dirty = JSON.stringify(draft) !== JSON.stringify(preferences.settings)
  const general = <div className="tasks-fields">
    <label>Статус по умолчанию<Select value={draft.defaultStatus} onChange={value => set('defaultStatus', value)}
      options={defaultStatuses.map(item => ({ label: item.name, value: item.id }))} /></label>
    <label>Приоритет по умолчанию<Select value={draft.defaultPriority} options={priorityOptions} onChange={value => set('defaultPriority', value)} /></label>
    <label>Раздел по умолчанию<Select options={options(viewNames)} value={draft.defaultView} onChange={value => set('defaultView', value)} /></label>
    <label>Режим по умолчанию<Select options={options(modeNames)} value={draft.defaultMode} onChange={value => set('defaultMode', value)} /></label>
    <label>Сортировка<Select options={options(sortNames)} value={draft.sort} onChange={value => set('sort', value)} /></label>
    <label>Группировка<Select options={options(groupNames)} value={draft.group} onChange={value => set('group', value)} /></label>
    <label>Начало недели<Select options={weekdayOptions} value={draft.weekStart} onChange={value => set('weekStart', value)} /></label>
    <label>Напоминать по умолчанию за, мин<InputNumber min={0} max={525600} value={draft.defaultReminderMinutes}
      onChange={value => set('defaultReminderMinutes', value)} placeholder="Без напоминания" /></label>
    <Checkbox checked={draft.showCompleted} onChange={event => set('showCompleted', event.target.checked)}>Показывать выполненные задачи</Checkbox>
    <Checkbox checked={draft.remindersEnabled} onChange={event => set('remindersEnabled', event.target.checked)}>Доставлять напоминания</Checkbox>
    <Typography.Text type="secondary">Часовой пояс {preferences.timeZone}</Typography.Text>
  </div>
  const tabs = (Object.keys(texts) as TaxonomyKey[]).map(key => ({
    key, label: texts[key].plural, children: <Taxonomy kind={key} items={draft[key]} change={items => {
      setDraft(current => {
        const next = { ...current, [key]: items }
        if (key === 'statuses' && items.some(item => item.id === next.defaultStatus && item.archived)) next.defaultStatus = 'todo'
        return next
      })
    }} />,
  }))
  return <Card>
    <fieldset className="tasks-settings-fieldset" disabled={save.isPending}>
      <Tabs items={[{ key: 'general', label: 'Общие', children: general }, ...tabs]} />
      {save.error && <Alert type="error" showIcon title={save.error.message} />}
      <Flex gap={8} wrap className="tasks-settings-actions">
        <Button type="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(draft)}>Сохранить</Button>
        <Button disabled={!dirty} onClick={() => { setDraft(preferences.settings); save.reset() }}>Отменить изменения</Button>
      </Flex>
    </fieldset>
  </Card>
}

export function TasksSettings() {
  const prefs = usePreferences()
  return <Page title="Настройки задач" actions={<Link to={taskPath}><Button>К задачам</Button></Link>}>
    {prefs.isPending ? <Loading /> : prefs.error ? <Failure error={prefs.error} retry={() => void prefs.refetch()} />
      : <SettingsForm preferences={prefs.data} />}
  </Page>
}
