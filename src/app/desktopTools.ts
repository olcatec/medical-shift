import type { FacilityStore } from '../data/store.ts'
import { callTool } from '../mcp/tools.ts'
import { startSolver } from './solver.ts'

/** 接続しているAIの多くは、数分で待つのをやめる */
const TIME_LIMIT = 100

/** PC版で、AIから頼まれた操作を行う。画面には、いつもの保存と同じように反映される */
export const runDesktopTool = (store: FacilityStore, name: string, args: unknown) => callTool({
  store, role: 'admin', staffId: null, facilityName: '',
  solve: async (p) => (await startSolver(p, TIME_LIMIT).result)!,
}, name, args)
