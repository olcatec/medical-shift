// Claude Desktop に追加するファイル（.mcpb）を作る。中身は、このPCのアプリを起動してつなぐだけの小さなスクリプト
import { crc32 } from 'node:zlib'

/** 圧縮しないZIP。ファイル名は半角英数字だけを使う */
export function zip(files) {
  const parts = [], index = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const file = Buffer.from(name), data = Buffer.from(text)
    const common = Buffer.alloc(26) // 版、フラグ、圧縮なし、時刻、日付、CRC、大きさ、名前の長さ
    common.writeUInt16LE(20, 0)
    common.writeUInt16LE(0x21, 8) // 1980-01-01
    common.writeUInt32LE(crc32(data), 10)
    common.writeUInt32LE(data.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(file.length, 22)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(offset, 10)
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, file)
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), common, file, data)
    offset += 4 + common.length + file.length + data.length
  }
  const directory = Buffer.concat(index), end = Buffer.alloc(22), count = Object.keys(files).length
  end.write('PK\x05\x06', 'latin1')
  end.writeUInt16LE(count, 8)
  end.writeUInt16LE(count, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, directory, end])
}

export const bundle = ({ command, args, version }) => zip({
  'manifest.json': JSON.stringify({
    manifest_version: '0.3', name: 'medical-shift', display_name: 'シフト作成', version,
    description: 'このPCのシフト作成アプリ（medical-shift）につなぎます。アプリを開いている間だけ使えます。',
    author: { name: 'OLCATEC' }, license: 'AGPL-3.0-only', repository: { type: 'git', url: 'https://github.com/olcatec/medical-shift' },
    server: { type: 'node', entry_point: 'server.js', mcp_config: { command: 'node', args: ['${__dirname}/server.js'], env: {} } },
    tools_generated: true, compatibility: { platforms: ['win32'] },
  }, null, 2),
  'server.js': `const { spawn } = require('node:child_process')
const child = spawn(${JSON.stringify(command)}, ${JSON.stringify(args)}, { stdio: ['pipe', 'pipe', 'inherit'] })
child.on('error', () => { console.error('シフト作成アプリが見つかりません。アプリをインストールし直した場合は、このファイルを作り直してください'); process.exit(1) })
child.on('exit', (code) => process.exit(code ?? 1))
process.stdin.pipe(child.stdin)
child.stdout.pipe(process.stdout)
`,
})
