import { defineConfig } from 'vite'

/** PC版の接続口。本体は外部のライブラリを使わないため、1つのファイルにまとめる */
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: { ssr: 'src/mcp/stdio.ts', outDir: 'dist-mcp', target: 'node24', license: { fileName: 'licenses.txt' } },
})
