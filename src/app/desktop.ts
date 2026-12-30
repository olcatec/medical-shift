import type { Persistence } from '../data/local.ts'
import type { State } from '../../electron/updater.js'

export interface Backup { name: string; kind: 'daily' | 'restore' | 'import' | 'update' | 'broken'; time: number }
/** AIの設定に書く、接続口の起動方法 */
export interface McpInfo { on: boolean; command: string; args: string[] }
export interface UpdateInfo { current: string; auto: boolean; state: State }

declare global {
  interface Window {
    /** Electron版だけに存在する。electron/preload.cjs が用意する */
    desktop?: Persistence & {
      /** 閉じる前に行う処理。終わるまで（最大5秒）閉じない */
      onClosing(f: () => Promise<unknown>): void
      savePdf(name: string): Promise<void>
      listBackups(): Promise<Backup[]>
      /** 読み込みで置き換える前の内容を残す */
      createBackup(): Promise<void>
      restoreBackup(name: string): Promise<void>
      updateInfo(): Promise<UpdateInfo>
      checkUpdate(): Promise<UpdateInfo>
      setAutoUpdate(on: boolean): Promise<UpdateInfo>
      installUpdate(): Promise<void>
      mcpInfo(): Promise<McpInfo>
      setMcp(on: boolean): Promise<McpInfo>
      /** Claude Desktop に追加するファイルを保存する。やめたら false */
      saveMcpBundle(): Promise<boolean>
      /** AIから頼まれた操作。結果の文字列を返す */
      onTool(f: (name: string, args: unknown) => Promise<string>): void
      onUpdateState(f: (s: State) => void): void
    }
  }
}
export const desktop = window.desktop
