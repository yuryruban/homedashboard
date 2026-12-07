import { lazy, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Alert, App, Button, Card, Form, Input, Typography } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import { QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { DesignProvider, Failure, Loading } from '../../../packages/ui'
import { RuntimeContext } from '../../../packages/ui/runtime'
import { ApiError, clearSession, queryClient, request, useAuth } from './api'
import { Brand } from './Brand'
import 'antd/dist/reset.css'
import './style.css'

const Shell = lazy(() => import('./shell').then(module => ({ default: module.Shell })))
const runtime = { request }
type AppSession = { csrf: string; expiresAt: string }

function SignIn() {
  const setSession = useAuth(state => state.setSession)
  const [form] = Form.useForm<{ password: string }>()
  const login = useMutation({
    mutationFn: (value: { password: string }) => request<AppSession>('auth/login', 'POST', value),
    onSuccess: session => { form.resetFields(); setSession(session) },
  })
  return <main className="login-screen">
    <Card className="login-card">
      <Brand />
      <Typography.Title level={1}>Вход</Typography.Title>
      <Typography.Paragraph type="secondary">Введите пароль для доступа к рабочему пространству.</Typography.Paragraph>
      <Form form={form} layout="vertical" onFinish={value => login.mutate(value)} requiredMark={false}>
        <Form.Item name="password" label="Пароль" rules={[{ required: true, message: 'Введите пароль' }]}>
          <Input.Password autoFocus autoComplete="current-password" maxLength={1024} />
        </Form.Item>
        {login.error && <Alert type="error" showIcon title={login.error.message} />}
        <Button className="login-submit" block type="primary" htmlType="submit" loading={login.isPending}>Войти <ArrowRightOutlined /></Button>
      </Form>
    </Card>
  </main>
}

function Root() {
  const session = useAuth(state => state.session)
  const setSession = useAuth(state => state.setSession)
  const initial = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      try { return await request<AppSession>('auth/session') }
      catch (error) { if (error instanceof ApiError && error.status === 401) return null; throw error }
    },
    enabled: !session, staleTime: Infinity, refetchOnWindowFocus: false,
  })
  useEffect(() => { if (initial.data && !session) setSession(initial.data) }, [initial.data, session, setSession])
  useEffect(() => {
    if (!session) return
    let timer: number
    const expiresAt = Date.parse(session.expiresAt)
    const scheduleExpiry = () => {
      const remaining = expiresAt - Date.now()
      if (remaining <= 0) clearSession()
      else timer = window.setTimeout(scheduleExpiry, Math.min(2 ** 31 - 1, remaining))
    }
    scheduleExpiry()
    // Revalidate when a restored or idle tab becomes visible.
    const verify = () => {
      if (document.visibilityState === 'visible') void request('auth/session').catch(() => undefined)
    }
    const restore = (event: PageTransitionEvent) => { if (event.persisted) clearSession() }
    document.addEventListener('visibilitychange', verify)
    window.addEventListener('pageshow', restore)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', verify)
      window.removeEventListener('pageshow', restore)
    }
  }, [session])
  if (session) return <Suspense fallback={<Loading />}><Shell /></Suspense>
  if (initial.isPending || initial.data) return <Loading />
  if (initial.error) return <div className="login-screen"><Failure error={initial.error} retry={() => void initial.refetch()} /></div>
  return <SignIn />
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter><QueryClientProvider client={queryClient}><RuntimeContext.Provider value={runtime}>
    <DesignProvider dark={false}><App><Root /></App></DesignProvider>
  </RuntimeContext.Provider></QueryClientProvider></BrowserRouter>,
)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => undefined) })
}
