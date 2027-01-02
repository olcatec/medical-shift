import { defineConfig } from 'vite'

/** 共有のプロジェクトへ反映するとき（scripts/deploy.ts）だけ、データベースと公開先を埋め込む */
const shared = process.env.APP_DATABASE
const define = shared ? Object.fromEntries(['APP_DATABASE', 'APP_ORIGIN'].map((k) => [`process.env.${k}`, JSON.stringify(process.env[k])])) : {}

/** クラウド版で動かす Cloud Functions。functions/package.json にあるもの以外を1つにまとめる */
export default defineConfig({
  publicDir: false,
  define,
  ssr: { noExternal: true, external: ['firebase', 'firebase-admin', 'firebase-functions', 'highs'] },
  build: {
    ssr: shared ? 'src/functions/shared.ts' : 'src/functions/index.ts', outDir: 'functions', emptyOutDir: false, target: 'node24',
    rolldownOptions: { external: [/^firebase(-admin|-functions)?(\/|$)/, 'highs'], output: { entryFileNames: 'index.js' } },
  },
})
