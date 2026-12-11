import { useState } from 'react'
import { CheckOutlined, CloseOutlined, DownOutlined, EllipsisOutlined, PauseOutlined, PlayCircleOutlined, PlusOutlined,
  RightOutlined, SoundOutlined, StepForwardOutlined } from '@ant-design/icons'
import { Button, Flex, Input, InputNumber, Typography } from 'antd'
import type { Entry, Result, Settings } from '../contracts'
import { resultMetrics } from '../calculations'
import { ExercisePhoto } from './exercise-library'
import { TrainingMenu } from './layout'
import { DragHandle } from './routine-controls'
import { Numbers, factor, fieldsFor, planSummary, unit } from './shared'
import { applyPreset, clockText, groupedSets, newSet, workingWeight } from './workout-session'
import type { SetResult, Timer } from './workout-session'

const presets = [
  { seconds: 60, label: '1 мин' }, { seconds: 90, label: '1,5 мин' },
  { seconds: 120, label: '2 мин' }, { seconds: 180, label: '3 мин' },
]
const number = (value: number) => Number(value.toFixed(2))

function StepControl({ name, value, step, max, onChange }: {
  name: string; value?: number; step: number; max: number; onChange: (value?: number) => void
}) {
  return <div className="workout-step">
    <Button type="text" aria-label={'Уменьшить: ' + name} disabled={value === undefined || value <= 0}
      onClick={() => onChange(Math.max(0, number((value ?? 0) - step)))}>−</Button>
    <InputNumber controls={false} min={0} max={max} precision={step === 1 ? 0 : 2}
      inputMode={step === 1 ? 'numeric' : 'decimal'} aria-label={name} value={value ?? null}
      formatter={step === 1 ? undefined : (value, info) => info.userTyping ? info.input :
        value == null ? '' : String(Number(value))}
      onChange={value => onChange(value === null ? undefined : number(Math.max(0, Math.min(max, value))))} />
    <Button type="text" aria-label={'Увеличить: ' + name} disabled={value !== undefined && value >= max}
      onClick={() => onChange(Math.min(max, number((value ?? 0) + step)))}>+</Button>
  </div>
}

export type RestControls = {
  timer?: Timer; remaining: number; duration: number; resting: boolean; ended?: string;
  start: (seconds: number, kind?: Timer['kind']) => void; durationChange: (seconds: number) => void;
  pause: () => void; stop: () => void; sound: boolean; toggleSound: () => void;
}
function RestTimer({ timer, remaining, duration, resting, ended, start, durationChange, pause, stop, sound, toggleSound, rounds }: RestControls & { rounds?: number }) {
  return <div className="workout-rest">
    <Flex align="center" justify="space-between" gap={6} wrap>
      <Typography.Text strong>{timer?.kind === 'round' ? 'Таймер раунда' : 'Таймер отдыха'}</Typography.Text>
      <Button type="text" icon={<SoundOutlined />} aria-label="Звук таймера" aria-pressed={sound} onClick={toggleSound} />
    </Flex>
    <div className="workout-rest-presets">{presets.map(({ seconds, label }) =>
      <Button key={seconds} type={duration === seconds ? 'primary' : 'default'} aria-pressed={duration === seconds}
        onClick={() => start(seconds)}>{label}</Button>)}</div>
    {timer ? <Flex className="workout-countdown" align="center" gap={6} wrap>
      <output aria-label="Осталось времени">{clockText(remaining)}</output>
      <Button aria-label={timer.countdown.state === 'paused' ? 'Продолжить таймер' : 'Пауза таймера'}
        icon={timer.countdown.state === 'paused' ? <PlayCircleOutlined /> : <PauseOutlined />} onClick={pause} />
      <Button onClick={stop}>{timer.kind === 'rest' && resting ? 'К подходу' : 'Остановить таймер'}</Button>
    </Flex> : (ended || resting) && <Flex align="center" gap={6} wrap>
      {ended && <Typography.Text role="status">{ended}</Typography.Text>}
      {resting && <Button onClick={stop}>К подходу</Button>}
    </Flex>}
    <details className="workout-secondary">
      <summary>Другой интервал</summary>
      <Flex gap={6} align="center" wrap>
        <label>Секунды отдыха <InputNumber aria-label="Отдых, с" min={1} max={86400} value={duration}
          onChange={next => { if (next && next <= 86400) durationChange(next) }} /></label>
        <Button onClick={() => start(duration)}>Запустить отдых</Button>
        {rounds !== undefined && <Button onClick={() => start(rounds, 'round')}>Таймер раунда</Button>}
      </Flex>
    </details>
  </div>
}

type ExerciseCardProps = {
  item: Entry; row: Result; prefs: Settings; scope: string; expanded: boolean; editable: boolean; active: boolean;
  onToggle: () => void; onDetails: () => void; update: (fn: (current: Result) => Result) => void;
  setState: (set: SetResult, state: NonNullable<SetResult['state']>) => void;
  exerciseState: (state: Result['state']) => void;
  rest: RestControls; previous?: Result; previousInfo?: string; onReplace: () => void; onRemove: () => void;
  onMove: (step: number) => void; onDrop: (target: string) => void; first: boolean; last: boolean;
}

export function WorkoutExercise(props: ExerciseCardProps) {
  const { item, row, prefs, expanded, editable, active, onToggle, update, rest, previous, previousInfo, exerciseState } = props
  const [comment, setComment] = useState(false)
  const hasSets = groupedSets(item)
  const hasWeight = hasSets && (item.exercise.loadKind !== 'bodyweight' || item.exercise.metrics.includes('weight'))
  const ratio = factor('weight', prefs)
  const weight = workingWeight(row, item)
  const weightUnit = unit('weight', prefs)
  const finishedSets = row.sets.filter(set => set.state === 'done' || (set.state === undefined && row.state === 'done')).length
  const readOnlyValues = resultMetrics(row)
  const firstPending = row.sets.find(set => set.state === 'pending')?.id
  const stepWeight = (name: string, amount: number | undefined, change: (value?: number) => void) =>
    <StepControl name={name} step={2.5} max={number(5000 * ratio)} value={amount === undefined ? undefined : number(amount * ratio)}
      onChange={value => change(value === undefined ? undefined : Math.min(5000, value / ratio))} />
  const changeWeight = (value?: number) => update(current => ({ ...current, workingWeight: value ?? null,
    sets: current.sets.map(set => set.state === 'pending' ? { ...set, weight: value } : set) }))
  const changeSet = (set: SetResult, patch: Partial<SetResult>) => update(current => ({
    ...current, sets: current.sets.map(candidate => candidate.id === set.id ? { ...candidate, ...patch } : candidate),
  }))
  const applyPrevious = () => {
    if (!previous) return
    update(current => {
      const sets = previous.sets.filter(set => set.state !== 'pending' && set.state !== 'skipped')
      const retained = current.sets.filter(set => set.state !== 'pending')
      const preserved = Math.max(0, sets.length - retained.length)
      return { ...current, metrics: previous.metrics, workingWeight: previous.workingWeight ?? previous.metrics.weight,
        sets: [...retained, ...sets.slice(0, preserved).map(set => newSet(set.reps, set.weight ?? previous.metrics.weight))] }
    })
  }
  return <article className="workout-exercise" data-expanded={expanded || undefined} data-exercise-state={row.state}
    data-traning-drop={item.id} data-traning-scope={props.scope}>
    <button className="workout-exercise-heading" type="button" aria-expanded={expanded} onClick={onToggle}>
      <ExercisePhoto value={item.exercise} compact />
      <span><strong>{item.exercise.name}</strong><span>{planSummary(item.plan, prefs) || 'Без заданных показателей'}</span></span>
      <span className="workout-exercise-state">
        {row.state === 'done' ? <CheckOutlined aria-label="Выполнено" /> : row.state === 'skipped' ? <StepForwardOutlined aria-label="Пропущено" /> : null}
        {expanded ? <DownOutlined aria-hidden="true" /> : <RightOutlined aria-hidden="true" />}
      </span>
    </button>
    {expanded && <div className="workout-exercise-body">
      {item.note && <Typography.Text type="secondary">{item.note}</Typography.Text>}
      {!editable ? <>
        <Typography.Text>{row.state === 'done' ? 'Выполнено' : row.state === 'skipped' ? 'Пропущено' : 'Без отметки'} · {planSummary(row.metrics, prefs)}</Typography.Text>
        {row.sets.length > 0 && <ul className="workout-set-results">{row.sets.map((set, index) =>
          <li key={set.id ?? index}>Подход {index + 1} · {set.reps} повт.{set.weight === undefined ? '' : ' · ' + number(set.weight * ratio) + ' ' + (weightUnit ?? '')}
            {set.state === 'skipped' ? ' · пропущен' : set.state === 'pending' ? ' · без отметки' : ''}
            {set.restSeconds === undefined ? '' : ' · отдых ' + clockText(set.restSeconds)}</li>)}</ul>}
        {row.sets.length > 0 && <Typography.Text type="secondary">{readOnlyValues.sets} подх. · {readOnlyValues.reps} повт.</Typography.Text>}
        {row.note && <Typography.Text>{row.note}</Typography.Text>}
        <Button onClick={props.onDetails}>Техника упражнения</Button>
      </> : <>
        {active && <RestTimer {...rest} rounds={item.exercise.metrics.includes('rounds')
          ? row.metrics.roundSeconds ?? item.plan.roundSeconds ?? prefs.roundSeconds : undefined} />}
        {hasSets && <>
          <div className="workout-plan">
            {hasWeight && <div className="workout-working-weight"><Typography.Text>Рабочий вес, {weightUnit}</Typography.Text>
              {stepWeight('Рабочий вес', weight, changeWeight)}</div>}
            <div className="workout-presets" aria-label="Быстрые подходы">
              {prefs.quick.map(({ sets, reps }, index) => <Button key={index} onClick={() =>
                update(current => ({ ...current, plannedSets: sets, plannedReps: reps,
                  sets: applyPreset(current, sets, reps, workingWeight(current, item)) }))}>{sets} × {reps}</Button>)}
            </div>
          </div>
          <div className="workout-sets" data-weight={hasWeight || undefined}>
            {row.sets.length > 0 && <div className="workout-set-heading" aria-hidden="true">
              <span>№</span>{hasWeight && <span>Вес ({weightUnit})</span>}<span>Повторения</span><span />
            </div>}
            {row.sets.map((set, index) => <div className="workout-set-line" key={set.id ?? index}
              data-set-state={set.state} data-current={set.id !== undefined && set.id === firstPending || undefined}>
              <TrainingMenu label={'Подход ' + (index + 1)} menu={{ items: [
                { key: 'skip', label: set.state === 'skipped' ? 'Вернуть подход' : 'Пропустить подход' },
                { key: 'remove', label: 'Удалить подход', danger: true },
              ], onClick: ({ key }) => {
                if (key === 'skip') props.setState(set, set.state === 'skipped' ? 'pending' : 'skipped')
                if (key === 'remove') update(current => ({ ...current, plannedSets: current.sets.length - 1,
                  sets: current.sets.filter(candidate => candidate.id !== set.id) }))
              } }}><Button type="text" aria-label={'Действия подхода ' + (index + 1)}>{index + 1}</Button></TrainingMenu>
              {hasWeight && stepWeight('Вес подхода ' + (index + 1), set.weight, weight => changeSet(set, { weight }))}
              <StepControl name={'Повторения подхода ' + (index + 1)} step={1} max={2_147_483_647} value={set.reps}
                onChange={reps => changeSet(set, { reps: reps ?? 0 })} />
              <Button className="workout-set-done" aria-pressed={set.state === 'done'}
                aria-label={(set.state === 'done' ? 'Снять выполнение подхода ' : 'Выполнить подход ') + (index + 1)}
                icon={set.state === 'skipped' ? <CloseOutlined /> : <CheckOutlined />}
                onClick={() => props.setState(set, set.state === 'done' ? 'pending' : 'done')} />
              {set.restSeconds !== undefined && <small className="workout-actual-rest">Фактический отдых {clockText(set.restSeconds)}</small>}
            </div>)}
          </div>
          <Button icon={<PlusOutlined aria-hidden="true" />} onClick={() => update(current => ({ ...current, plannedSets: current.sets.length + 1,
            sets: [...current.sets, newSet(current.sets.at(-1)?.reps ?? item.plan.reps ?? 0, workingWeight(current, item))],
          }))}>Добавить подход</Button>
        </>}
        {!hasSets && <Numbers fields={fieldsFor(item.exercise, true).filter(metric => metric !== 'restSeconds')}
          value={row.metrics} onChange={metrics => update(current => ({ ...current, metrics }))} prefs={prefs} large />}
        {previous && <details className="workout-secondary">
          <summary>Прошлый результат</summary>
          {previousInfo && <Typography.Text type="secondary">{previousInfo}</Typography.Text>}
          <Button onClick={applyPrevious}>Как в прошлый раз</Button>
        </details>}
        <Flex gap={6} wrap align="center" className="workout-exercise-tools">
          <Button type="text" onClick={() => setComment(!comment)} aria-expanded={comment}>{row.note ? 'Комментарий' : 'Добавить комментарий'}</Button>
          <DragHandle scope={props.scope} label={'Перетащить ' + item.exercise.name} onDrop={props.onDrop} />
          <TrainingMenu label={item.exercise.name} menu={{ items: [
            { key: 'details', label: 'Техника упражнения' }, { key: 'replace', label: 'Заменить упражнение' },
            { key: 'up', label: 'Выше', disabled: props.first }, { key: 'down', label: 'Ниже', disabled: props.last },
            { key: 'remove', label: 'Убрать упражнение', danger: true },
          ], onClick: ({ key }) => {
            if (key === 'details') props.onDetails()
            if (key === 'replace') props.onReplace()
            if (key === 'up' || key === 'down') props.onMove(key === 'up' ? -1 : 1)
            if (key === 'remove') props.onRemove()
          } }}><Button type="text" icon={<EllipsisOutlined />} aria-label={'Действия с упражнением: ' + item.exercise.name} /></TrainingMenu>
        </Flex>
        {comment && <Input.TextArea autoSize={{ minRows: 2, maxRows: 5 }} placeholder="Комментарий к результату" aria-label="Комментарий к результату"
          maxLength={5000} value={row.note} onChange={event => {
            const note = event.target.value
            update(current => ({ ...current, note }))
          }} />}
        <div className="workout-exercise-finish">
          <Button icon={<StepForwardOutlined aria-hidden="true" />} onClick={() => exerciseState(row.state === 'skipped' ? 'pending' : 'skipped')}>
            {row.state === 'skipped' ? 'Вернуть' : 'Пропустить'}
          </Button>
          <Button className="workout-complete" icon={<CheckOutlined aria-hidden="true" />} onClick={() => exerciseState(row.state === 'done' ? 'pending' : 'done')}>
            {row.state === 'done' ? 'Снять отметку' : 'Выполнено'}
          </Button>
        </div>
        {row.sets.length > 0 && <Typography.Text type="secondary">Подходы {finishedSets} / {row.sets.length}</Typography.Text>}
      </>}
    </div>}
  </article>
}
