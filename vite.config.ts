import { defineConfig } from 'vitest/config'
import { copyFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import tailwind from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'

/** 施設ごとの設定（config.local.json）があれば、配布する config.json と置き換える */
const localConfig = {
  name: 'local-config',
  apply: 'build' as const,
  writeBundle({ dir }: { dir?: string }) {
    if (dir && existsSync('config.local.json')) copyFileSync('config.local.json', path.join(dir, 'config.json'))
  },
}

export default defineConfig({
  plugins: [vue(), tailwind(), localConfig],
  worker: { format: 'es' },
  test: {
    testTimeout: 60_000,
    projects: [
      { extends: true, test: { name: 'unit', include: ['tests/*.test.ts'] } },
      { extends: true, test: { name: 'emulator', include: ['tests/emulator/*.test.ts'] } },
    ],
  },
})
