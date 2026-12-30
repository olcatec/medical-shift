import { McpServer } from '@modelcontextprotocol/server'
import type { Tool } from './tools.ts'

const INSTRUCTIONS = `医療機関のシフト作成アプリ「medical-shift」に接続しています。
- 最初に get_overview で、今日の日付と使える月を確かめてください。
- 希望の提出や下書きの変更は、内容を利用者に確かめてから行ってください。
- シフトの公開、設定、権限の変更はできません。アプリの画面で行うよう案内してください。
- 返す内容には職員の氏名などの個人情報が含まれます。頼まれていない相手や場所へ送らないでください。
- 有休の残日数、勤怠、給与、法令への適合は扱っていません。推測で答えないでください。`

/** ツールの一覧から、1つの接続に応じるサーバーを作る。call は失敗したら例外を投げる */
export function createServer(tools: Tool[], version: string, call: (name: string, args: unknown) => Promise<string>): McpServer {
  const server = new McpServer({ name: 'medical-shift', title: 'シフト作成', version }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS })
  for (const t of tools) {
    server.registerTool(t.name, {
      title: t.title, description: t.description, inputSchema: t.input,
      annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: t.destructive ?? false, idempotentHint: true, openWorldHint: false },
    }, async (args: unknown) => {
      try {
        return { content: [{ type: 'text' as const, text: await call(t.name, args) }] }
      } catch (e) {
        return { content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }], isError: true }
      }
    })
  }
  return server
}
