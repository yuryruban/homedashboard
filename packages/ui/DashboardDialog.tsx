import { Drawer, Grid, Modal } from 'antd'
import type { ReactNode } from 'react'

export function DashboardDialog({ title, close, busy, children }: {
  title: string; close(): void; busy?: boolean; children: ReactNode
}) {
  const desktop = Grid.useBreakpoint().md
  const cancel = () => { if (!busy) close() }
  return desktop
    ? <Modal open title={title} footer={null} onCancel={cancel}>{children}</Modal>
    : <Drawer open title={title} placement="bottom" size="min(80dvh, 580px)" onClose={cancel}
      styles={{ body: { paddingBottom: 'max(24px, env(safe-area-inset-bottom))' } }}>{children}</Drawer>
}
