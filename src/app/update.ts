import { ref } from 'vue'
import { desktop, type UpdateInfo } from './desktop.ts'

/** PC版の更新の状態。上部のお知らせと「データ」の画面で共有する */
export const update = ref<UpdateInfo | null>(null)
if (desktop) {
  desktop.onUpdateState((state) => { if (update.value) update.value = { ...update.value, state } })
  desktop.updateInfo().then((v) => { update.value = v }, () => {})
}
export const installUpdate = () => desktop!.installUpdate()
export async function checkUpdate() { update.value = await desktop!.checkUpdate() }
export async function setAutoUpdate(on: boolean) { update.value = await desktop!.setAutoUpdate(on) }
