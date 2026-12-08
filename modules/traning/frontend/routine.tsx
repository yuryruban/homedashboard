import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Card, Flex, Form, Input, InputNumber, Select } from 'antd'
import type { Entry, Exercise, Settings, Template } from '../contracts'
import { ExerciseDetailsBody } from './catalog'
import { ExercisePicker } from './exercise-picker'
import { ReorderActions, replaceEntry, snapshot } from './routine-controls'
import { Numbers, fieldsFor, options, sportNames } from './shared'

export function RoutineFields({ value, setValue, prefs, children }: {
  value: Template; setValue: (value: Template) => void; prefs: Settings; children?: ReactNode
}) {
  const [detail, setDetail] = useState<Exercise>()
  const [picker, setPicker] = useState<Entry | 'add'>()
  const items = (items: Entry[]) => setValue({ ...value, items })
  const replace = (id: string, entry: Entry) => items(value.items.map(item => item.id === id ? entry : item))
  return <>
    <div hidden={!!picker || !!detail}>
      <Form layout="vertical" component={false}>
        <Form.Item label="Название" required><Input aria-label="Название тренировки" value={value.name} onChange={event => setValue({ ...value, name: event.target.value })} maxLength={160} /></Form.Item>
        <div className="traning-fields">
          <Form.Item label="Вид спорта"><Select value={value.sport} aria-label="Вид спорта"
            options={options(sportNames).filter(option => prefs.sports.includes(option.value) || option.value === value.sport)}
            onChange={sport => setValue({ ...value, sport })} /></Form.Item>
          <Form.Item label="План, мин"><InputNumber value={value.minutes} aria-label="Длительность, минуты" min={1} max={1440} precision={0}
            onChange={minutes => { if (minutes) setValue({ ...value, minutes }) }} /></Form.Item>
        </div>
        <Form.Item label="Описание"><Input.TextArea aria-label="Описание тренировки" value={value.description} onChange={event => setValue({ ...value, description: event.target.value })} /></Form.Item>
        <Form.Item label="Комментарии"><Input.TextArea aria-label="Комментарии к тренировке" value={value.note} onChange={event => setValue({ ...value, note: event.target.value })} /></Form.Item>
        {children}
        <Flex vertical gap={8}>
          {value.items.map(item => <div key={item.id} data-traning-drop={item.id} data-traning-scope={value.id}>
            <Card size="small" title={<Button type="link" onClick={() => setDetail(item.exercise)}>{item.exercise.name}</Button>}
              extra={<ReorderActions entries={value.items} item={item} scope={value.id} change={items} />}>
              <Flex vertical gap={8}>
                <Numbers fields={fieldsFor(item.exercise, false)} value={item.plan} prefs={prefs} onChange={plan => replace(item.id, { ...item, plan })} />
                <Input value={item.note} placeholder="Комментарий к упражнению" aria-label="Комментарий к упражнению"
                  onChange={event => replace(item.id, { ...item, note: event.target.value })} />
                <Flex wrap gap={6}>
                  <Button onClick={() => setPicker(item)}>Заменить упражнение</Button>
                  <Button onClick={() => items(value.items.filter(entry => entry.id !== item.id))}>Убрать</Button>
                </Flex>
              </Flex>
            </Card>
          </div>)}
          <Button onClick={() => setPicker('add')}>Добавить упражнения</Button>
        </Flex>
      </Form>
    </div>
    <div hidden={!picker}>
      <ExercisePicker sport={value.sport} prefs={prefs} items={value.items} replace={picker === 'add' ? undefined : picker}
        onCancel={() => setPicker(undefined)} onAdd={exercises => {
          if (picker && picker !== 'add' && exercises[0]) replace(picker.id, replaceEntry(picker, exercises[0], prefs))
          else items([...value.items, ...exercises.map(exercise => snapshot(exercise, prefs))])
          setPicker(undefined)
        }} />
    </div>
    {detail && <Flex vertical gap={8}>
      <Button onClick={() => setDetail(undefined)}>К составу</Button>
      <ExerciseDetailsBody key={detail.id} value={detail} />
    </Flex>}
  </>
}
