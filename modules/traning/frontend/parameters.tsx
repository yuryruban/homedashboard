import { TrainingDialog, TrainingDrawer, TrainingHistory, TrainingLayout } from './layout'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, App, Button, Card, Checkbox, Flex, Form, Input, InputNumber, Progress, Select, Statistic, Typography } from 'antd'
import { useRuntime } from '../../../packages/ui/runtime'
import { backup, measurement, noticeTypes, settings } from '../contracts'
import type { Backup, Measurement, Settings } from '../contracts'
import { calculate, formulas, localDate, weightProgress } from '../calculations'
import type { Measured } from '../calculations'
import { DataState, Empty, download, options, root, sportNames, useData, usePrefs, useWrite } from './shared'

export const measureLabels = { height: 'Рост, см', weight: 'Вес, кг', fat: 'Доля жира, %', muscle: 'Мышечная масса, кг',
  waist: 'Талия, см', chest: 'Грудь, см', hips: 'Бёдра, см', arm: 'Рука, см', leg: 'Нога, см', pulse: 'Пульс в покое',
  target: 'Целевой вес, кг' }
export const calculationLabels = { bmi: 'BMI', bmr: 'BMR, ккал', tdee: 'TDEE, ккал', calories: 'Цель, ккал',
  protein: 'Белки, г', lipids: 'Жиры, г', carbs: 'Углеводы, г', fatMass: 'Жировая масса, кг', lean: 'Безжировая масса, кг' }
const activities = { low: 'Малоподвижный', light: 'Лёгкий', medium: 'Средний', high: 'Высокий', veryHigh: 'Очень высокий' }
const goals = { lose: 'Снижение веса', maintain: 'Поддержание веса', gain: 'Набор мышечной массы' }
const notices = { upcoming: 'Предстоящая тренировка', missed: 'Пропущенная тренировка', measurement: 'Обновление параметров',
  inactivity: 'Длительное отсутствие тренировок', record: 'Персональный рекорд', weekly: 'Еженедельная сводка',
  monthly: 'Ежемесячная сводка', rest: 'Окончание отдыха', round: 'Окончание раунда' }
const measurementFields = Object.entries(measureLabels).map(([key, label]) => ({ key: key as keyof typeof measureLabels, label }))
const resultFields = Object.entries(calculationLabels).map(([key, label]) => ({ key: key as keyof typeof calculationLabels, label }))
const calculationFormula = { bmi: 'bmi', bmr: 'bmr', tdee: 'tdee', calories: 'calories',
  protein: 'macros', lipids: 'macros', carbs: 'macros', fatMass: 'composition', lean: 'composition' } as const

export function MeasurementsPage() {
  const { prefs } = usePrefs()
  const result = useData<Measured[]>('measurements')
  const save = useWrite('measurements')
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState<Measurement>()
  const [view, setView] = useState<Measured>()
  const rows = result.data ?? []
  const latest = rows[0]
  const firstWeight = rows.filter(value => value.weight !== undefined).at(-1)?.weight
  const newMeasurement = (): Measurement => {
    const { calculated: _, ...previous } = latest ?? {} as Partial<Measured>
    return { ...previous, id: crypto.randomUUID(), day: localDate(new Date(), prefs.timeZone) }
  }
  const onAction = params.get('action') === 'update-measurement' && result.isSuccess
  const current = editing ?? (onAction ? newMeasurement() : undefined)
  const progress = weightProgress(firstWeight, latest?.weight, latest?.target ?? prefs.weightGoal)
  const close = () => { setEditing(undefined); setParams({}, { replace: true }) }
  const measurementActions = (row: Measured) => <Flex gap={6} wrap>
    <Button onClick={() => setView(row)}>Открыть</Button>
    <Button onClick={() => { const { calculated: _, ...value } = row; setEditing(value) }}>Изменить</Button>
  </Flex>
  return <TrainingLayout route="measurements" actions={<Button type="primary" onClick={() => setEditing(newMeasurement())}>Добавить измерение</Button>}>
    <DataState query={result} />
    {result.data && !latest && <Empty text="Измерений пока нет" />}
    {latest && <Card size="small" title={'Измерение от ' + latest.day}>
      <div className="training-metrics">
        <Statistic title="Вес, кг" value={latest.weight ?? '—'} />
        {rows.find((row, index) => index > 0 && row.weight !== undefined)?.weight !== undefined && latest.weight !== undefined &&
          <Statistic title="Изменение веса, кг" value={Number((latest.weight - rows.find((row, index) => index > 0 && row.weight !== undefined)!.weight!).toFixed(1))} />}
        {resultFields.flatMap(({ key, label }) => {
          const value = latest.calculated[key]
          return value === null || value === undefined ? [] : [
            <span title={formulas[calculationFormula[key]]} key={key}><Statistic title={label + ' · ориентир'} value={value} /></span>,
          ]
        })}
      </div>
      {progress !== null && <div title={formulas.target} style={{ marginTop: 14 }}>
        <Typography.Text>Прогресс к целевому весу</Typography.Text><Progress percent={progress} />
      </div>}
      <Button className="training-card-action" onClick={() => setView(latest)}>Формулы и параметры</Button>
    </Card>}
    {!!rows.length && <TrainingHistory rowKey={row => row.id} rows={rows} tableWidth={560} label="История измерений"
      mobileCard={row => <Flex vertical gap={8}>
        <Typography.Text strong>{row.day}</Typography.Text>
        <Typography.Text type="secondary">Вес · {row.weight == null ? '—' : row.weight + ' кг'} · BMI {row.calculated.bmi ?? '—'}
          {' · Цель '}{row.calculated.calories == null ? '—' : row.calculated.calories + ' ккал'}</Typography.Text>
        {measurementActions(row)}
      </Flex>}
      columns={[
        { title: 'Дата', dataIndex: 'day' }, { title: 'Вес, кг', dataIndex: 'weight' },
        { title: 'BMI', render: (_, row) => row.calculated.bmi ?? '—' },
        { title: 'Цель, ккал', render: (_, row) => row.calculated.calories ?? '—' },
        { title: 'Действия', render: (_, row) => measurementActions(row) },
      ]} />}
    {current && <MeasurementEditor key={editing?.id ?? 'quick'} value={current} close={close} save={input => save.mutate(input, { onSuccess: close })}
      pending={save.isPending} error={save.error?.message} />}
    {view && <TrainingDialog open title={'Измерение от ' + view.day} onCancel={() => setView(undefined)} footer={null}>
      <Flex vertical gap={7}>
        {view.birth && <Typography.Text>Дата рождения · {view.birth}</Typography.Text>}
        {view.sex && <Typography.Text>Пол для формулы · {view.sex === 'female' ? 'Женский' : 'Мужской'}</Typography.Text>}
        {view.activity && <Typography.Text>Активность · {activities[view.activity]}</Typography.Text>}
        {view.goal && <Typography.Text>Цель · {goals[view.goal]}</Typography.Text>}
        {measurementFields.map(({ key, label }) => view[key] !== undefined && <Typography.Text key={key}>{label} · {view[key]}</Typography.Text>)}
        <Typography.Title level={4}>Ориентировочные показатели</Typography.Title>
        {resultFields.map(({ key, label }) => <div key={key}><Typography.Text strong>{label} · {view.calculated[key] ?? '—'}</Typography.Text>
          <div><Typography.Text type="secondary">{formulas[calculationFormula[key]]}</Typography.Text></div></div>)}
        <a href="https://pubmed.ncbi.nlm.nih.gov/2305711/" target="_blank" rel="noreferrer">Исследование Миффлина — Сан Жеора</a>
      </Flex>
    </TrainingDialog>}
  </TrainingLayout>
}
function MeasurementEditor({ value, close, save, pending, error }: {
  value: Measurement; close: () => void; save: (value: Measurement) => void; pending: boolean; error?: string
}) {
  const [form] = Form.useForm()
  const [detail, setDetail] = useState('')
  const [preview, setPreview] = useState(() => calculate(value))
  const clean = (fields: Record<string, unknown>) => measurement.safeParse({
    ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== '' && value !== null)), id: value.id,
  })
  return <TrainingDrawer open title="Физические параметры" size="min(650px, 100vw)" onClose={close} footer={<Flex gap={8} justify="end">
    <Button onClick={close}>Отмена</Button><Button type="primary" onClick={() => form.submit()} loading={pending}>Сохранить</Button>
  </Flex>}>
    {(detail || error) && <Alert type="error" title={detail || error} />}
    <Form layout="vertical" form={form} initialValues={value}
      onValuesChange={(_, fields) => { const parsed = clean(fields); if (parsed.success) setPreview(calculate(parsed.data)) }}
      onFinish={fields => {
        const parsed = clean(fields)
        if (parsed.success) save(parsed.data)
        else setDetail(parsed.error.issues.map(issue => (measureLabels[issue.path[0] as keyof typeof measureLabels] ?? '') + ' ' + issue.message).join(' · '))
      }}>
      <div className="traning-fields">
        <Form.Item name="day" label="Дата измерения" rules={[{ required: true }]}><Input type="date" /></Form.Item>
        <Form.Item name="birth" label="Дата рождения"><Input type="date" /></Form.Item>
        <Form.Item name="sex" label="Пол для формулы"><Select allowClear options={options({ female: 'Женский', male: 'Мужской' })} /></Form.Item>
        <Form.Item name="activity" label="Активность"><Select allowClear options={options(activities)} /></Form.Item>
        <Form.Item name="goal" label="Цель"><Select allowClear options={options(goals)} /></Form.Item>
        {measurementFields.map(({ key, label }) => <Form.Item key={key} name={key} label={label}>
          <InputNumber min={key === 'pulse' ? 20 : 0.1} precision={key === 'pulse' ? 0 : 1} />
        </Form.Item>)}
      </div>
      <Typography.Text type="secondary">Предварительно · BMI {preview.bmi ?? '—'} · BMR {preview.bmr ?? '—'} · TDEE {preview.tdee ?? '—'} ккал</Typography.Text>
    </Form>
  </TrainingDrawer>
}

const numSettings = [
  ['averageDays', 'Период расчёта средних, дней', 1, 3650], ['restSeconds', 'Отдых по умолчанию, с', 1],
  ['roundSeconds', 'Раунд по умолчанию, с', 1], ['weeklyGoal', 'Цель тренировок за неделю', 0, 99],
  ['weightGoal', 'Целевой вес, кг', 1, 700], ['measurementDays', 'Обновление параметров, дней', 1, 3650],
  ['leadMinutes', 'Напоминать до начала, мин', 0, 10080], ['missedMinutes', 'Отмечать пропуск после окончания, мин', 0, 10080],
  ['inactivityDays', 'Напоминать при отсутствии занятий, дней', 1, 3650], ['summaryHour', 'Час доставки сводок', 0, 23],
] as const
export function PreferencesPage() {
  const prefs = usePrefs()
  const runtime = useRuntime()
  const { message } = App.useApp()
  const restore = useWrite<Record<string, number>>('restore', 'POST')
  const backupInput = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<Backup>()
  const [exporting, setExporting] = useState(false)
  async function exportBackup() {
    setExporting(true)
    try { download('traning-backup-v1.json', await runtime.request<Backup>(root + 'backup')) }
    catch (error) { void message.error((error as Error).message) }
    finally { setExporting(false) }
  }
  async function choose(input?: File) {
    if (!input) return
    try {
      const result = backup.safeParse(JSON.parse(await input.text()))
      if (!result.success) throw new Error('Файл не соответствует формату резервной копии v1')
      setFile(result.data)
    } catch (error) { void message.error((error as Error).message) }
  }
  return <TrainingLayout route="preferences">
    <DataState query={prefs} />
    {prefs.data && <SettingsForm key={JSON.stringify(prefs.data)} value={prefs.data} />}
    <Card size="small" title="Резервная копия">
      <Flex align="center" gap={8} wrap>
        <Button onClick={() => void exportBackup()} loading={exporting}>Экспорт данных</Button>
        <Button onClick={() => backupInput.current?.click()}>Импорт копии</Button>
        <input hidden ref={backupInput} type="file" accept=".json,application/json" onChange={event => {
          void choose(event.target.files?.[0]); event.target.value = ''
        }} />
      </Flex>
    </Card>
    {file && <TrainingDialog open title="Импорт резервной копии" onCancel={() => setFile(undefined)} okText="Добавить записи" cancelText="Отмена"
      confirmLoading={restore.isPending} onOk={() => restore.mutate(file, { onSuccess: report => {
        setFile(undefined); void message.success('Добавлено записей: ' + Object.values(report).reduce((sum, value) => sum + value, 0))
      } })}>
      <p>В файле: {file.exercises.length} упр., {file.templates.length} шабл., {file.workouts.length} трен., {file.measurements.length} измерений.</p>
      <p>Совпадающие записи сохранятся. Настройки будут взяты из файла.</p>
    </TrainingDialog>}
  </TrainingLayout>
}
function SettingsForm({ value }: { value: Settings }) {
  const save = useWrite('preferences')
  const { message } = App.useApp()
  const [error, setError] = useState('')
  return <Form layout="vertical" initialValues={value} onFinish={fields => {
    const input = settings.safeParse({ ...fields, weightGoal: fields.weightGoal ?? undefined })
    if (!input.success) { setError(input.error.issues.map(issue => issue.path.join('.') + ' · ' + issue.message).join(', ')); return }
    save.mutate(input.data, { onSuccess: () => { setError(''); void message.success('Настройки сохранены') } })
  }}>
    <Flex vertical gap={12}>
      {(error || save.error) && <Alert title={error || save.error?.message} type="error" />}
      <Card size="small" title="Календарь и учёт">
        <div className="traning-fields">
          <Form.Item label="Вид календаря" name="calendar"><Select options={options({ day: 'День', week: 'Неделя', month: 'Месяц' })} /></Form.Item>
          <Form.Item label="Единицы результатов" name="units"><Select options={options({ metric: 'Кг и км', imperial: 'Фунты и мили' })} /></Form.Item>
          <Form.Item label="Часовой пояс" name="timeZone" rules={[{ required: true }]}><Input placeholder="Asia/Yerevan" /></Form.Item>
        </div>
        <Form.Item name="monday" valuePropName="checked"><Checkbox>Неделя начинается с понедельника</Checkbox></Form.Item>
        <Form.Item name="sports" label="Активные виды спорта"><Select mode="multiple" options={options(sportNames)} /></Form.Item>
        <div className="traning-fields">
          {numSettings.slice(0, 5).map(([name, label, min, max]) =>
            <Form.Item key={name} name={name} label={label} rules={[{ required: name !== 'weightGoal' }]}>
              <InputNumber min={min} max={max} precision={name === 'weightGoal' ? 1 : 0} />
            </Form.Item>)}
        </div>
      </Card>
      <Card size="small" title="Быстрый ввод">
        <Form.List name="quick">{(fields, { add, remove }) => <Flex gap={6} wrap align="center">
          {fields.map(field => <Flex gap={3} align="center" key={field.key}>
            <Form.Item name={[field.name, 'sets']} rules={[{ required: true }]} style={{ margin: 0 }}><InputNumber aria-label="Подходы" min={1} max={100} precision={0} /></Form.Item>
            × <Form.Item name={[field.name, 'reps']} rules={[{ required: true }]} style={{ margin: 0 }}><InputNumber aria-label="Повторения" min={1} max={1000} precision={0} /></Form.Item>
            <Button type="text" aria-label="Убрать комбинацию" onClick={() => remove(field.name)}>×</Button>
          </Flex>)}
          <Button onClick={() => add({ sets: 3, reps: 10 })}>Добавить комбинацию</Button>
        </Flex>}</Form.List>
      </Card>
      <Card size="small" title="Уведомления">
        <div className="traning-grid">{noticeTypes.map(type => <Form.Item key={type} name={['notices', type]} valuePropName="checked">
          <Checkbox>{notices[type]}</Checkbox>
        </Form.Item>)}</div>
        <div className="traning-fields">{numSettings.slice(5).map(([name, label, min, max]) => <Form.Item key={name} name={name} label={label} rules={[{ required: true }]}>
          <InputNumber min={min} max={max} precision={0} />
        </Form.Item>)}</div>
        <Form.Item name="timerSound" valuePropName="checked"><Checkbox>Звук таймеров</Checkbox></Form.Item>
      </Card>
      <Flex className="training-save"><Button type="primary" htmlType="submit" loading={save.isPending}>Сохранить настройки</Button></Flex>
    </Flex>
  </Form>
}
