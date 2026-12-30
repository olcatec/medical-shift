import { defineConfig } from 'vite'

/** クラウド版の接続口（Cloud Functions）。functions/package.json にあるもの以外を1つにまとめる */
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true, external: ['firebase', 'firebase-admin', 'firebase-functions', 'highs'] },
  build: {
    ssr: 'src/mcp/function.ts', outDir: 'functions', emptyOutDir: false, target: 'node24',
    rolldownOptions: { external: [/^firebase(-admin|-functions)?(\/|$)/, 'highs'], output: { entryFileNames: 'index.js' } },
  },
})
