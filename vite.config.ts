import { defineConfig } from 'vitest/config'
import tailwind from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue(), tailwind()],
  worker: { format: 'es' },
  test: {
    testTimeout: 60_000,
    projects: [
      { extends: true, test: { name: 'unit', include: ['tests/*.test.ts'] } },
      { extends: true, test: { name: 'emulator', include: ['tests/emulator/*.test.ts'] } },
    ],
  },
})
