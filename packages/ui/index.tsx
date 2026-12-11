import { Alert, Button, Card, ConfigProvider, Empty, Flex, Result, Spin, Typography, theme } from 'antd'
import ruRU from 'antd/locale/ru_RU'
import { AppstoreOutlined, FileTextOutlined, FolderOutlined, HomeOutlined, LinkOutlined, SettingOutlined, StarOutlined } from '@ant-design/icons'
import type { ReactNode } from 'react'
import type { IconName } from '../sdk'

const iconMap = { home: HomeOutlined, app: AppstoreOutlined, folder: FolderOutlined, link: LinkOutlined,
  notes: FileTextOutlined, settings: SettingOutlined, star: StarOutlined }
export function Icon({ name }: { name: IconName }) {
  const Component = iconMap[name] ?? AppstoreOutlined
  return <Component />
}
export function DesignProvider({ dark, children }: { dark: boolean; children: ReactNode }) {
  return <ConfigProvider locale={ruRU} theme={{
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: { colorPrimary: dark ? '#84a8ff' : '#325ed8', borderRadius: 10, fontSize: 14,
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      colorBgLayout: dark ? '#101722' : '#f3f5f8', colorBgContainer: dark ? '#192331' : '#ffffff',
      colorBorderSecondary: dark ? '#293747' : '#e7ebf2' },
    components: { Menu: { darkItemBg: '#121d2c', darkSubMenuItemBg: '#121d2c', darkItemSelectedBg: '#263a57',
      darkItemColor: '#b1bfd2', darkItemSelectedColor: '#fff', itemBorderRadius: 9 },
      Card: { bodyPadding: 22 }, Button: { controlHeight: 36 }, Input: { controlHeight: 38 } },
  }}>{children}</ConfigProvider>
}
export function Page({ title, titleIcon, description, actions, children }: {
  title: string; titleIcon?: ReactNode; description?: string; actions?: ReactNode; children: ReactNode
}) {
  const heading = <div><Typography.Title level={1}>{title}</Typography.Title>
    {description && <Typography.Paragraph type="secondary">{description}</Typography.Paragraph>}</div>
  return <section className="page">
    <div className="page-heading">
      {titleIcon ? <Flex align="center" gap={16}>{titleIcon}{heading}</Flex> : heading}
      {actions && <Flex wrap gap={8}>{actions}</Flex>}
    </div>
    {children}
  </section>
}
export function Loading() { return <div className="loading" role="status" aria-label="Загрузка"><Spin size="large" /></div> }
export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  return <Alert showIcon type="error" title="Не удалось загрузить данные"
    description={error instanceof Error ? error.message : 'Повторите попытку'}
    action={retry && <Button onClick={retry}>Повторить</Button>} />
}
export function EmptyState({ text, action }: { text: string; action?: ReactNode }) {
  return <Card><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text}>{action}</Empty></Card>
}
export function Missing() { return <Result status="404" title="Страница недоступна" subTitle="Проверьте, включён ли модуль." /> }
