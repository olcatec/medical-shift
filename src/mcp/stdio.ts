import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import type { Readable, Writable } from 'node:stream'
import { createServer } from './server.ts'
import { toolsFor } from './tools.ts'

/** PC版の接続口。electron/mcp.js から使えるよう、dist-mcp/stdio.js にまとめる */
export function serve(o: { input: Readable; output: Writable; version: string; call: (name: string, args: unknown) => Promise<string> }) {
  // PC版にはログインがなく、使う人が管理者にあたる
  const tools = toolsFor({ role: 'admin', staffId: null })
  return serveStdio(() => createServer(tools, o.version, o.call), { transport: new StdioServerTransport(o.input, o.output) })
}
