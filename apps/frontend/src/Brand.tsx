import { AppstoreOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'

export function Brand({ compact = false }: { compact?: boolean }) {
  return <Link to="/" className="brand" aria-label="Personal Dashboard">
    <span className="brand-mark"><AppstoreOutlined /></span>{!compact && <span>Personal<br /><strong>Dashboard</strong></span>}
  </Link>
}
