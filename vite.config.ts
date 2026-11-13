import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  if (mode === 'cloud') {
    const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
    if (env.VITE_FIREBASE_TARGET !== 'cloud' || !env.VITE_FIREBASE_PROJECT_ID ||
      env.VITE_FIREBASE_PROJECT_ID.startsWith('demo-') || !env.VITE_FIREBASE_API_KEY || !env.VITE_FIREBASE_APP_ID) {
      throw new Error('雲端設定不完整，請建立 .env.cloud.local（參考 .env.cloud.example）；拒絕部署指向本機模擬器的網站。')
    }
  }
  return { plugins: [react()] }
})
