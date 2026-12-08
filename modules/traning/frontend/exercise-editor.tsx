import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useRuntime } from '../../../packages/ui/runtime'
import { Alert, Button, Collapse, Flex, Input, InputNumber, Segmented, Select, Tag, Typography } from 'antd'
import { CameraOutlined, UploadOutlined } from '@ant-design/icons'
import { defaultMetrics, muscleName, muscleTree, sportCategories } from '../classification'
import { exercise as schema } from '../contracts'
import type { Exercise } from '../contracts'
import { DataState, Empty, Screen, options, parseVideo, root, sportNames, useData, useWrite } from './shared'
import { ExercisePhoto, MuscleMap, difficulties, kinds, labelsOptions, metricOptions, photoUrl, useLibraryTheme } from './exercise-library'
import { normal, useStored } from './template-tools'

export function blankExercise(sport: Exercise['sport'] = 'strength'): Exercise {
  return { id: crypto.randomUUID(), name: '', description: '', benefit: '', technique: '', mistakes: '', kind: 'compound',
    primary: [], secondary: [], equipment: [], difficulty: 'easy', sport, metrics: defaultMetrics(sport, 'compound'),
    favorite: false, archived: false }
}
function copiedExercise(value: Exercise): Exercise {
  return { ...value, id: crypto.randomUUID(), name: value.name.slice(0, 150) + ' (копия)', favorite: false, archived: false, pinRank: null, createdAt: undefined }
}
export async function encodePhoto(file: Blob) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Поддерживаются JPEG, PNG и WebP')
  if (file.size > 15 * 1024 * 1024) throw new Error('Изображение больше 15 МБ')
  const image = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 720 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Браузер не обработал изображение')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const encoded = canvas.toDataURL('image/webp', 0.8)
    return encoded.length <= 180_000 ? encoded : canvas.toDataURL('image/webp', 0.6)
  } finally { image.close() }
}
async function fetchPhoto(value: string) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Укажите HTTPS-ссылку на изображение')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12_000)
  try {
    const response = await fetch(url.href, { mode: 'cors', credentials: 'omit', signal: controller.signal, referrerPolicy: 'no-referrer' })
    if (!response.ok || !response.body) throw new Error('Источник не вернул изображение')
    const reader = response.body.getReader()
    const chunks: ArrayBuffer[] = []
    let length = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 15 * 1024 * 1024) { await reader.cancel(); throw new Error('Изображение больше 15 МБ') }
      chunks.push(new Uint8Array(value).buffer)
    }
    return await encodePhoto(new Blob(chunks, { type: (response.headers.get('content-type') || '').split(';')[0] }))
  } finally { clearTimeout(timer) }
}

export function VisualMuscles({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const [query, setQuery] = useState('')
  const [map, setMap] = useState(false)
  const toggle = (label: string) => onChange(value.includes(label) ? value.filter(item => item !== label) : [...value, label])
  const known = new Set(Object.entries(muscleTree).flatMap(([group, children]) => [group, ...children]))
  return <div className="exercise-muscle-editor">
    <Flex wrap gap={4}>
      {value.map(label => <Tag key={label} closable onClose={event => { event.preventDefault(); toggle(label) }}>{label}</Tag>)}
    </Flex>
    <Flex gap={6}>
      <Input value={query} aria-label="Поиск по группам мышц" placeholder="Найти мышцу" allowClear onChange={event => setQuery(event.target.value)} />
      <Button onClick={() => setMap(!map)} aria-expanded={map}>Схема мышц</Button>
    </Flex>
    {map && <MuscleMap selected={value} onChange={onChange} />}
    <div className="exercise-muscle-choices">{Object.entries(muscleTree).flatMap(([group, children]) => {
      const visible = [group, ...children].filter(label => normal(label + ' ' + group).includes(normal(query)))
      return visible.length ? [<fieldset key={group}><legend>{group}</legend><div className="exercise-categories">
        {visible.map(label => <button type="button" key={label} aria-pressed={value.includes(label)} onClick={() => toggle(label)}>{label}</button>)}
      </div></fieldset>] : []
    })}</div>
    {!!query.trim() && query.trim().length <= 80 && ![...known].some(value => normal(value) === normal(query)) &&
      <Button size="small" onClick={() => { toggle(muscleName(query.trim())); setQuery('') }}>Добавить «{query.trim()}»</Button>}
  </div>
}

type FormProps = { initial: Exercise; draftKey: string; catalog: Exercise[]; onSaved: (value: Exercise) => void; onCancel: () => void; inline?: boolean }
export function ExerciseForm({ initial, draftKey, catalog, onSaved, onCancel, inline }: FormProps) {
  const runtime = useRuntime()
  const [value, setValue] = useStored(draftKey, initial)
  const [videoText, storeVideo] = useStored<string | undefined>(draftKey + '.video', undefined)
  const [error, setError] = useState('')
  const [photoBusy, setPhotoBusy] = useState(false)
  const [url, setUrl] = useState('')
  const [moreUrl, setMoreUrl] = useState(false)
  const [drag, setDrag] = useState(false)
  const save = useWrite<Exercise>('exercises')
  const colors = useLibraryTheme()
  const set = <K extends keyof Exercise,>(field: K, next: Exercise[K]) => setValue({ ...value, [field]: next })
  const categoryChoices = sportCategories[value.sport] ?? []
  const needsMuscle = ['strength', 'functional'].includes(value.sport)
  const typed = normal(value.name)
  const similar = typed.length > 2 ? catalog.filter(item => item.id !== value.id && !item.archived &&
    [item.name, ...(item.aliases ?? [])].some(label => normal(label).includes(typed) || typed.includes(normal(label)))).slice(0, 3) : []
  const stampPhoto = (image: string, imageSource?: string) =>
    setValue({ ...value, image, imageRemoved: false, imageSource, credit: undefined })
  async function addPhoto(file?: File) {
    if (!file) return
    setPhotoBusy(true); setError('')
    try { stampPhoto(await encodePhoto(file)) } catch (error) { setError((error as Error).message) }
    finally { setPhotoBusy(false) }
  }
  async function addFromUrl() {
    setPhotoBusy(true); setError('')
    try {
      const address = new URL(url.trim())
      let photo: string
      if (['upload.wikimedia.org', 'wger.de'].includes(address.hostname) && address.protocol === 'https:') {
        const { image } = await runtime.request<{ image: string }>(root + 'exercise-image', 'POST', { url: address.href })
        photo = await encodePhoto(await (await fetch(image)).blob())
      } else photo = await fetchPhoto(address.href)
      stampPhoto(photo, address.href); setMoreUrl(false); setUrl('')
    } catch (error) { setError((error as Error).name === 'TypeError' ? 'Источник недоступен. Загрузите файл с устройства или укажите прямую ссылку Wikimedia Commons или Wger.' : (error as Error).message) }
    finally { setPhotoBusy(false) }
  }
  async function attach(file: File | undefined, field: 'gallery' | 'muscleImage') {
    if (!file) return
    setPhotoBusy(true)
    try {
      const image = await encodePhoto(file)
      if (field === 'gallery') set('gallery', [...(value.gallery ?? []), image].slice(0, 4))
      else set('muscleImage', image)
    } catch (error) { setError((error as Error).message) } finally { setPhotoBusy(false) }
  }
  function finish(item: Exercise) {
    try {
      localStorage.removeItem(draftKey)
      localStorage.removeItem(draftKey + '.video')
    } catch { /* storage may be unavailable */ }
    onSaved(item)
  }
  function submit() {
    setError('')
    if (!value.name.trim()) { setError('Введите название упражнения'); return }
    if (needsMuscle && !value.primary.length && !value.category) { setError('Выберите основную мышцу или укажите категорию'); return }
    if (!needsMuscle && categoryChoices.length && !value.category && !value.primary.length) { setError('Выберите категорию упражнения'); return }
    try {
      const parsed = schema.safeParse({ ...value, growth: value.sport === 'strength' ? value.growth : undefined,
        video: videoText === undefined ? value.video : parseVideo(videoText), imageSource: value.imageSource || undefined,
        source: value.source || undefined })
      if (!parsed.success) { setError('Проверьте формат полей · ' + parsed.error.issues.map(issue => issue.path.join('.')).join(', ')); return }
      save.mutate(parsed.data, { onSuccess: finish })
    } catch (error) { setError((error as Error).message) }
  }
  const strings = (field: 'aliases' | 'tags' | 'equipment') =>
    <Select mode="tags" value={value[field]} tokenSeparators={[',']} onChange={items => set(field, items)} />
  const textarea = (field: 'description' | 'benefit' | 'setup' | 'technique' | 'mistakes' | 'breathing', label: string) =>
    <label key={field}>{label}<Input.TextArea maxLength={5000} autoSize={{ minRows: 2 }} value={value[field]} onChange={event => set(field, event.target.value)} /></label>
  const imageOrEmpty = (image?: string) => image && photoUrl(image) ? <img alt="" src={photoUrl(image)} loading="lazy" className="exercise-thumb" /> : null
  return <div className="exercise-editor exercise-library" style={colors}>
    <div className="exercise-editor-actions">
      <Typography.Text type="secondary" role="status">Черновик сохраняется на устройстве</Typography.Text>
      <Button onClick={onCancel}>Назад</Button>
      <Button type="primary" loading={save.isPending} disabled={photoBusy} onClick={submit}>Сохранить упражнение</Button>
    </div>
    {(error || save.error) && <Alert showIcon type="error" title={error || save.error?.message} />}
    <section className="exercise-editor-main">
      <div className="exercise-editor-media">
        <div className="exercise-file-drop" data-drag={drag} onDragOver={event => { event.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)} onDrop={event => { event.preventDefault(); setDrag(false); void addPhoto(event.dataTransfer.files[0]) }}>
          {value.image && photoUrl(value.image) ? <ExercisePhoto value={value} /> :
            <div className="exercise-drop-placeholder"><CameraOutlined /><Typography.Text type="secondary">Перетащите изображение сюда</Typography.Text></div>}
        </div>
        <Flex gap={6} wrap>
          <label className="exercise-file-button"><UploadOutlined />{value.image ? 'Заменить фото' : 'Загрузить фото'}
            <input aria-label="Файл изображения" type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy}
              onChange={event => { void addPhoto(event.target.files?.[0]); event.target.value = '' }} /></label>
          <Button size="small" onClick={() => setMoreUrl(!moreUrl)}>По URL</Button>
          {value.image && <Button size="small" danger onClick={() => setValue({ ...value, image: undefined, imageRemoved: true, imageSource: undefined, credit: undefined })}>Удалить фото</Button>}
        </Flex>
        {moreUrl && <div className="exercise-editor-fields">
          <label>Ссылка на изображение<Input aria-label="Ссылка на изображение" value={url} placeholder="https://" onChange={event => setUrl(event.target.value)} /></label>
          <Button onClick={() => void addFromUrl()} loading={photoBusy} disabled={!url.trim()}>Сохранить изображение</Button>
        </div>}
      </div>
      <div className="exercise-editor-fields">
        <label>Название<Input aria-label="Название упражнения" maxLength={160} placeholder="Например, тяга гантели" value={value.name}
          onChange={event => set('name', event.target.value)} /></label>
        {!!similar.length && <Flex gap={4} wrap><Typography.Text type="secondary">Похожие</Typography.Text>
          {similar.map(item => inline ? <Button key={item.id} type="link" size="small" onClick={() => finish(item)}>{item.name}</Button> :
            <Link key={item.id} to={'/' + root + 'exercise-view?exercise=' + item.id}>{item.name}</Link>)}
        </Flex>}
        <div className="exercise-filter-grid">
          <label>Вид спорта<Select aria-label="Вид спорта" value={value.sport} options={options(sportNames)} onChange={sport =>
            setValue({ ...value, sport, category: undefined, metrics: defaultMetrics(sport, value.kind, value.loadKind) })} /></label>
          <label>Тип<Select value={value.kind} options={options(kinds)} onChange={kind => setValue({ ...value, kind,
            metrics: defaultMetrics(value.sport, kind, value.loadKind) })} /></label>
          <label>Сложность<Select value={value.difficulty} options={options(difficulties)} onChange={difficulty => set('difficulty', difficulty)} /></label>
          <label>Оборудование{strings('equipment')}</label>
        </div>
        {!!categoryChoices.length && <label>Категория<Select aria-label="Категория упражнения" allowClear value={value.category}
          options={labelsOptions(categoryChoices)} onChange={category => set('category', category ?? null)} /></label>}
        {value.sport === 'strength' && <Segmented aria-label="Режим нагрузки" value={value.loadKind ?? 'weight'} options={[
          { value: 'weight', label: 'С весом' }, { value: 'bodyweight', label: 'Свой вес' }, { value: 'static', label: 'Статика' },
        ]} onChange={load => { const loadKind = load as Exercise['loadKind']; setValue({ ...value, loadKind, metrics: defaultMetrics(value.sport, value.kind, loadKind) }) }} />}
        <Typography.Text strong>Основные мышцы</Typography.Text>
        {needsMuscle ? <VisualMuscles value={value.primary} onChange={items => set('primary', items)} /> :
          <Collapse size="small" items={[{ key: 'primary', label: value.primary.join(', ') || 'Выбрать мышцы', children: <VisualMuscles value={value.primary} onChange={items => set('primary', items)} /> }]} />}
      </div>
    </section>
    <Collapse size="small" items={[
      { key: 'secondary', label: 'Дополнительные мышцы', children: <VisualMuscles value={value.secondary} onChange={items => set('secondary', items)} /> },
      { key: 'description', label: 'Описание и польза', children: <div className="exercise-editor-fields">{textarea('description', 'Описание')}{textarea('benefit', 'Польза')}</div> },
      { key: 'technique', label: 'Техника выполнения', children: <div className="exercise-editor-fields">{textarea('setup', 'Исходное положение')}{textarea('technique', 'Последовательность движений')}{textarea('breathing', 'Дыхание')}{textarea('mistakes', 'Ошибки')}</div> },
      { key: 'media', label: 'Фото и видео', children: <div className="exercise-editor-fields">
        <label>Ссылка на YouTube<Input value={videoText ?? value.video ?? ''} onChange={event => storeVideo(event.target.value)} /></label>
        <label>Источник основного изображения<Input value={value.imageSource ?? ''} onChange={event => set('imageSource', event.target.value)} /></label>
        <label>Автор и лицензия<Input maxLength={300} value={value.credit ?? ''} onChange={event => set('credit', event.target.value)} /></label>
        <Flex gap={8} wrap>{value.gallery?.map((image, index) => <div key={index}>{imageOrEmpty(image)}<Button size="small"
          aria-label={'Удалить фото ' + (index + 1)} onClick={() => set('gallery', value.gallery?.filter((_, position) => position !== index))}>Удалить</Button></div>)}</Flex>
        <label className="exercise-file-button">Дополнительное фото<input type="file" aria-label="Дополнительное фото"
          accept="image/jpeg,image/png,image/webp" disabled={(value.gallery?.length ?? 0) >= 4 || photoBusy}
          onChange={event => { void attach(event.target.files?.[0], 'gallery'); event.target.value = '' }} /></label>
        {imageOrEmpty(value.muscleImage)}
        <Flex gap={6} wrap><label className="exercise-file-button">Изображение мышц<input type="file" aria-label="Изображение мышц"
          accept="image/jpeg,image/png,image/webp" disabled={photoBusy} onChange={event => { void attach(event.target.files?.[0], 'muscleImage'); event.target.value = '' }} /></label>
          {value.muscleImage && <Button size="small" onClick={() => set('muscleImage', undefined)}>Удалить схему</Button>}</Flex>
      </div> },
      { key: 'plan', label: 'Рекомендации по нагрузке', children: <div className="exercise-filter-grid">
        {([['suggestedSets', 'Подходы'], ['suggestedReps', 'Повторения'], ['restSeconds', 'Отдых, с']] as const)
          .filter(([key]) => key === 'suggestedSets' ? value.sport === 'strength' || value.loadKind === 'static'
            : key === 'suggestedReps' ? value.metrics.includes('reps') : value.metrics.includes('restSeconds'))
          .map(([key, label]) => <label key={key}>{label}<InputNumber min={0} precision={0} value={value[key]}
            onChange={next => set(key, next ?? undefined)} /></label>)}
        {value.sport === 'strength' && <label>Потенциал роста (1–5)<InputNumber min={1} max={5} precision={0}
          value={value.growth} onChange={growth => set('growth', growth ?? undefined)} /></label>}
      </div> },
      { key: 'metrics', label: 'Измеряемые показатели', children: <Select mode="multiple" value={value.metrics}
        options={metricOptions} style={{ width: '100%' }} onChange={items => set('metrics', items)} /> },
      { key: 'extra', label: 'Дополнительные характеристики', children: <div className="exercise-editor-fields">
        <label>Альтернативные и английские названия{strings('aliases')}</label>
        <label>Теги{strings('tags')}</label>
        <label>Категория<Input value={value.category ?? ''} maxLength={80} onChange={event => set('category', event.target.value || null)} /></label>
        <label>Ссылка на источник<Input value={value.source ?? ''} onChange={event => set('source', event.target.value)} /></label>
      </div> },
    ]} />
  </div>
}
export function ExerciseEditorPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const catalog = useData<Exercise[]>('exercises')
  const id = params.get('exercise') ?? params.get('copy')
  const existing = catalog.data?.find(item => item.id === id)
  const close = () => navigate('/' + root + 'exercises')
  const editing = !!params.get('exercise')
  return <Screen route="exercise-editor" compact actions={<Link to={'/' + root + 'exercises'}>К каталогу</Link>}>
    <DataState query={catalog} />
    {catalog.data && id && !existing && <Empty text="Упражнение не найдено" />}
    {catalog.data && (!id || existing) && <ExerciseForm key={params.toString()} catalog={catalog.data}
      draftKey={'traning.exercise-draft.' + (editing ? id : id ? 'copy-' + id : 'new')}
      initial={existing ? editing ? existing : copiedExercise(existing) : blankExercise()} onCancel={close}
      onSaved={value => navigate('/' + root + 'exercise-view?exercise=' + value.id)} />}
  </Screen>
}

