<script setup lang="ts">
import { Download, TriangleAlert } from '@lucide/vue'
import { computed, ref, shallowRef } from 'vue'
import { serialize, type Data } from '../../data/local.ts'
import { parseImport, summarize } from '../../data/transfer.ts'
import BackupList from '../components/BackupList.vue'
import HelpTip from '../components/HelpTip.vue'
import { desktop } from '../desktop.ts'
import { download } from '../download.ts'
import { session, useCloud } from '../session.ts'
import { checkUpdate, installUpdate, setAutoUpdate, update } from '../update.ts'
import { isChecked, resetCheck, useTask } from '../useTask.ts'

const { store, facility, facilityId } = session.current!
const { busy, error, run } = useTask()
const pc = !!desktop && !session.demo
const notice = ref('')
const unlinked = ref(0)

const fileName = () => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, '0')
  return `シフト作成${facility.name ? `_${facility.name}` : ''}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`
}
const save = async () => download(fileName(), serialize(await store.readAll(), new Date()), 'application/json')
const exportFile = () => run(save)

// 読み込み: 内容を確かめてから置き換える
const picked = shallowRef<{ name: string; data: Data } | null>(null)
const summary = computed(() => picked.value && summarize(picked.value.data))
const pick = (e: Event) => run(async () => {
  const input = e.target as HTMLInputElement, file = input.files?.[0]
  notice.value = ''
  unlinked.value = 0
  picked.value = null
  if (!file) return
  try {
    if (file.size > 50_000_000) throw new Error('ファイルが大きすぎます')
    picked.value = { name: file.name, data: parseImport(await file.text()) }
  } finally {
    input.value = '' // 同じファイルを選び直せるようにする
  }
})
const replace = () => run(async () => {
  const { data } = picked.value!
  // 取り違えても戻せるよう、先に今の内容を残す
  if (pc) await desktop!.createBackup()
  else if (!session.demo) await save()
  // PC版では希望を募集しない
  if (session.mode === 'local') for (const p of Object.values(data.periods) as { deadline: Date | null }[]) p.deadline = null
  await store.replaceAll(data)
  picked.value = null
  notice.value = pc ? '読み込みました。前の内容は、下の自動バックアップにあります。' : session.demo ? '読み込みました' : '読み込みました。前の内容は、ダウンロードしたファイルにあります。'
  if (facilityId) {
    const members = await useCloud().access.listMembers(facilityId)
    unlinked.value = members.filter((m) => m.staffId && !(m.staffId in data.staff)).length
  }
})

const updating = useTask()
const toggleAuto = (e: Event) => updating.run(() => setAutoUpdate(isChecked(e))).then((ok) => { if (!ok) resetCheck(e, !!update.value?.auto) })
const STATUS = { idle: 'まだ確認していません', checking: '確認しています…', latest: '最新です', downloading: '新しい版を取り込んでいます…', ready: '新しい版の準備ができました' }
</script>

<template>
  <p v-if="error" class="error mb-2" role="alert">{{ error }}</p>
  <p v-if="notice" class="mb-4 rounded bg-teal-50 p-3 text-sm" role="status">{{ notice }}
    <template v-if="unlinked"><br />{{ unlinked }}名のメンバーは、対応するスタッフが見つかりません。<RouterLink to="/members" class="underline">メンバーと招待</RouterLink>で選び直してください。</template></p>
  <div class="flex flex-col gap-4">
    <section class="card" aria-label="書き出し">
      <h2 class="font-bold">書き出し <HelpTip about="書き出し">スタッフ、設定、休暇希望、シフトを1つのファイルに保存します。バックアップや、PC版とWeb版の間の引っ越しに使えます。{{ session.mode === 'cloud' ? 'ログインのアカウントと権限は含みません。' : '' }}</HelpTip></h2>
      <p class="mb-3 flex items-center gap-1.5 text-sm text-amber-900"><TriangleAlert class="size-4 shrink-0" />個人情報が入ります。{{ pc ? '故障に備えて、月に1回はPCの外にも保存してください' : '保管する場所に注意してください' }}</p>
      <button class="btn-primary" :disabled="busy" @click="exportFile"><Download class="size-4" />ファイルに保存</button>
    </section>

    <section class="card" aria-label="読み込み">
      <h2 class="font-bold">読み込み</h2>
      <p class="mb-3 flex items-center gap-1.5 text-sm text-amber-900"><TriangleAlert class="size-4 shrink-0" />今のデータをすべて置き換えます</p>
      <input type="file" accept=".json,application/json" aria-label="読み込むファイル" class="max-w-full text-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-slate-300 file:bg-white file:px-3 file:py-1.5" :disabled="busy" @change="pick" />
      <div v-if="picked && summary" class="mt-3 rounded bg-amber-50 p-3 text-sm">
        <p class="font-bold">{{ picked.name }}</p>
        <p class="my-2">スタッフ{{ summary.staff }}名、部門{{ summary.sections }}、休暇希望{{ summary.requests }}か月分、作成中のシフト{{ summary.drafts }}か月分、公開したシフト{{ summary.schedules }}か月分</p>
        <p class="mb-3">今のデータはすべて消えます。{{ pc || session.demo ? '' : '先に、今の内容をダウンロードします。' }}</p>
        <button class="btn-primary mr-2" :disabled="busy" @click="replace">置き換える</button>
        <button class="btn" :disabled="busy" @click="picked = null">やめる</button>
      </div>
    </section>

    <section v-if="pc" class="card" aria-label="自動バックアップ">
      <h2 class="mb-2 font-bold">自動バックアップ <span class="badge ml-1 font-normal">1日1回・30日分</span></h2>
      <BackupList :key="notice" />
    </section>

    <section v-if="pc && update" class="card" aria-label="アプリの更新">
      <h2 class="mb-2 font-bold">アプリの更新</h2>
      <p class="mb-2 text-sm">今の版: {{ update.current }}</p>
      <p v-if="update.state.status === 'off'" class="note">この版は、更新を自動で受け取りません。新しい版は手動でインストールしてください。</p>
      <template v-else>
        <p v-if="update.state.status === 'error'" class="error mb-2">{{ update.state.message }}</p>
        <p v-else class="mb-2 text-sm" role="status">{{ STATUS[update.state.status] }}{{ update.state.version ? `（${update.state.version}）` : '' }}</p>
        <p v-if="update.state.notes" class="mb-2 whitespace-pre-line rounded bg-slate-50 p-2 text-sm">{{ update.state.notes }}</p>
        <p v-if="updating.error.value" class="error mb-2" role="alert">{{ updating.error.value }}</p>
        <button v-if="update.state.status === 'ready'" class="btn-primary" :disabled="updating.busy.value" @click="updating.run(installUpdate)">更新して開き直す</button>
        <button v-else class="btn" :disabled="updating.busy.value || ['checking', 'downloading'].includes(update.state.status)" @click="updating.run(checkUpdate)">今すぐ確認</button>
        <div class="mt-3 flex items-center text-sm"><label class="flex items-center gap-2"><input type="checkbox" :checked="update.auto" @change="toggleAuto" />新しい版を自動で確認する</label><HelpTip about="自動の確認">確認のときに、シフトや職員の情報は送りません。</HelpTip></div>
      </template>
    </section>
  </div>
</template>
