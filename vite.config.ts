import { defineConfig } from 'vitest/config'
import { appendFileSync, copyFileSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import tailwind from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'

/** 施設ごとの設定（config.local.json）があれば、配布する config.json と置き換える。通し操作のテストには混ぜない */
const localConfig = {
  name: 'local-config',
  apply: (_: unknown, { command, mode }: { command: string; mode: string }) => command === 'build' && mode !== 'e2e',
  writeBundle({ dir }: { dir?: string }) {
    if (dir && existsSync('config.local.json')) copyFileSync('config.local.json', path.join(dir, 'config.json'))
  },
}

/** 自動作成のWorkerは別にビルドされ、ライセンスの一覧から漏れるため、HiGHSを書き足す */
const solverLicense = {
  name: 'solver-license',
  apply: 'build' as const,
  writeBundle({ dir }: { dir?: string }) {
    if (dir && existsSync(path.join(dir, 'licenses.txt'))) appendFileSync(path.join(dir, 'licenses.txt'), `\n## HiGHS / highs-js (MIT)\n\n${readFileSync('node_modules/highs/LICENSE', 'utf8')}`)
  },
}

export default defineConfig({
  plugins: [vue(), tailwind(), localConfig, solverLicense],
  worker: { format: 'es' },
  build: { license: { fileName: 'licenses.txt' } },
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    projects: [
      { extends: true, test: { name: 'unit', include: ['tests/*.test.ts'] } },
      { extends: true, test: { name: 'emulator', include: ['tests/emulator/*.test.ts'] } },
    ],
  },
})
