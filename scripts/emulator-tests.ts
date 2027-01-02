// エミュレータの中で、互いに依存しないテストを同時に実行する（npm run test:emulator から呼ばれる）
import { spawn } from 'node:child_process'

const run = (name: string, args: string[]) => new Promise<boolean>((resolve) => {
  let output = ''
  const child = spawn(process.execPath, args)
  child.stdout.on('data', (d) => { output += d })
  child.stderr.on('data', (d) => { output += d })
  child.on('close', (code) => {
    console.log(`\n===== ${name}: ${code === 0 ? '成功' : '失敗'} =====\n${output.trimEnd()}`)
    resolve(code === 0)
  })
})
const results = await Promise.all([
  run('権限ルールと保存処理', ['node_modules/vitest/vitest.mjs', 'run', '--project', 'emulator']),
  run('画面の通し操作', ['tests/e2e/cloud.ts']),
  run('受け渡しのログイン', ['tests/e2e/handoff.ts']),
])
process.exitCode = results.every(Boolean) ? 0 : 1
