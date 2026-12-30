import type { Persistence } from '../data/local.ts'

declare global {
  interface Window {
    /** Electron版だけに存在する。electron/preload.cjs が用意する */
    desktop?: Persistence & { savePdf(name: string): Promise<void> }
  }
}
export const desktop = window.desktop
