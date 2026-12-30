import type { Persistence } from '../data/local.ts'

declare global {
  interface Window {
    /** Electron版だけに存在する。electron/preload.cjs が用意する */
    desktop?: Persistence
  }
}
export const desktop = window.desktop
