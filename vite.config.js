import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/data/**',
        '**/*.sqlite*',
        '**/staff-access.txt',
      ],
    },
  },
  test: {
    include: ['tests/**/*.test.{ts,js}'],
    globalSetup: ['tests/global-setup.js'],
    hookTimeout: 30000,
    testTimeout: 15000,
  },
})
