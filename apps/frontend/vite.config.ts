import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const root = fileURLToPath(new URL('../..', import.meta.url))
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '')
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: `http://127.0.0.1:${env.PORT || 3000}`, changeOrigin: false } },
    },
    resolve: { dedupe: ['react', 'react-dom', 'antd', '@ant-design/icons', '@tanstack/react-query', 'react-router-dom'] },
  }
})
