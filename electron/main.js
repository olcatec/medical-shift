// 起動の入り口。--mcp を付けると、画面を出さずに、AIからの接続口として動く（electron/mcp.js）
if (process.argv.includes('--mcp')) await import('./mcp.js')
else await import('./app.js')
