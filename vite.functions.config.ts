import { defineConfig } from 'vite'

/** クラウド版で動かす Cloud Functions。functions/package.json にあるもの以外を1つにまとめる */
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true, external: ['firebase', 'firebase-admin', 'firebase-functions', 'highs'] },
  build: {
    ssr: 'src/functions.ts', outDir: 'functions', emptyOutDir: false, target: 'node24',
    rolldownOptions: { external: [/^firebase(-admin|-functions)?(\/|$)/, 'highs'], output: { entryFileNames: 'index.js' } },
  },
})
