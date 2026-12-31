<script setup lang="ts">
import { CalendarDays, CalendarHeart, Clock, Plus, Send } from '@lucide/vue'
import { onUnmounted, ref, shallowRef } from 'vue'
import type { NoticeDoc, WithId } from '../../data/schema.ts'
import { monthLabel } from '../../domain/calendar.ts'
import { HOOK_LABEL, hookKind, MAX_HOOKS, type Hook } from '../../notify/hooks.ts'
import HelpTip from '../components/HelpTip.vue'
import { hasNotify, isAdmin, session, useCloud } from '../session.ts'
import { describeError, useTask } from '../useTask.ts'

const { busy, error, run } = useTask()
const fid = session.current!.facilityId!
const { access } = useCloud()
const fail = (e: Error) => { error.value = describeError(e) }
const notices = shallowRef<WithId<NoticeDoc>[]>()
const hooks = shallowRef<Hook[]>()
if (hasNotify.value) {
  onUnmounted(access.watchNotices(fid, (n) => { notices.value = n }, fail))
  if (isAdmin.value) onUnmounted(access.watchHooks(fid, (h) => { hooks.value = h }, fail))
}

const url = ref('')
const add = () => run(async () => {
  const value = url.value.trim(), now = hooks.value ?? []
  if (!hookKind(value)) throw new Error('Slack、Google Chat、Microsoft Teamsで作った、投稿用のURLを入れてください')
  if (now.some((h) => h.url === value)) throw new Error('この投稿先は登録済みです')
  await access.saveHooks(fid, [...now, { id: crypto.randomUUID(), url: value }])
  url.value = ''
})
const remove = (h: Hook) => {
  if (confirm(`${name(h)}への投稿をやめますか？`)) void run(() => access.saveHooks(fid, hooks.value!.filter((x) => x.id !== h.id)))
}
// URLを知っている人は誰でも投稿できるため、画面には終わりの4文字だけを出す
const name = (h: Hook) => { const k = hookKind(h.url); return `${k ? HOOK_LABEL[k] : '不明な投稿先'}（…${h.url.slice(-4)}）` }
const title = (n: NoticeDoc) => n.type === 'test' ? 'テスト' : `${monthLabel(n.month)}の${{ published: `シフトの公開${n.version ? `（第${n.version}版）` : ''}`, opened: '希望の募集', remind: '希望の締切' }[n.type]}`
</script>

<template>
  <p v-if="error" class="error mb-2" role="alert">{{ error }}</p>
  <p v-if="!hasNotify">通知は使えません。</p>
  <div v-else class="flex max-w-3xl flex-col gap-4">
    <section class="card text-sm" aria-label="知らせる内容">
      <h2 class="mb-2 text-base font-bold">知らせる内容</h2>
      <ul class="flex flex-col gap-2">
        <li class="flex items-center gap-2"><CalendarDays class="size-4.5 shrink-0 text-teal-800" />シフトの公開と変更<HelpTip about="シフトの通知">公開のときに、知らせるかどうかを選べます。2回目からは、予定が変わった人だけに知らせます。</HelpTip></li>
        <li class="flex items-center gap-2"><CalendarHeart class="size-4.5 shrink-0 text-teal-800" />希望の募集<HelpTip about="募集の通知">募集を始めるときに、知らせるかどうかを選べます。</HelpTip></li>
        <li class="flex items-center gap-2"><Clock class="size-4.5 shrink-0 text-teal-800" />希望の締切の前日10時<span class="badge">自動</span><HelpTip about="締切の通知">まだ出していない人だけに知らせます。</HelpTip></li>
      </ul>
      <p class="note mt-3 flex items-center">ホームで「通知を受け取る」を押した端末に届きます<HelpTip about="届く内容" end>氏名や希望の中身は送りません。</HelpTip></p>
    </section>

    <section v-if="isAdmin && hooks" class="card" aria-label="チャットへの投稿">
      <h2 class="font-bold">チャットへの投稿</h2>
      <p class="note mb-3">Slack・Google Chat・Microsoft Teams　<a href="https://github.com/olcatec/medical-shift/blob/main/docs/notify.md" target="_blank" rel="noreferrer" class="underline">URLの作り方</a></p>
      <ul v-if="hooks.length" class="mb-3 text-sm">
        <li v-for="h in hooks" :key="h.id" class="flex items-center gap-3 border-b border-slate-100 py-1.5"><span class="grow">{{ name(h) }}</span>
          <button class="btn" :disabled="busy" :aria-label="`${name(h)}を外す`" @click="remove(h)">外す</button></li>
      </ul>
      <form v-if="hooks.length < MAX_HOOKS" class="flex flex-wrap gap-2" @submit.prevent="add">
        <input v-model="url" class="input min-w-0 grow" type="url" required autocomplete="off" aria-label="投稿用のURL" placeholder="https://hooks.slack.com/services/…" />
        <button class="btn-primary" :disabled="busy"><Plus class="size-4" />追加</button>
      </form>
      <button v-if="hooks.length" class="btn mt-3" :disabled="busy" @click="run(() => access.sendNotice(fid, 'test'))"><Send class="size-4" />試しに投稿する</button>
    </section>

    <section class="card" aria-label="送った記録">
      <h2 class="mb-2 font-bold">送った記録</h2>
      <p v-if="!notices" class="note">読み込み中…</p>
      <p v-else-if="!notices.length" class="note">まだありません。</p>
      <ul v-else class="text-sm">
        <li v-for="n in notices" :key="n.id" class="border-b border-slate-100 py-1.5">
          <span class="mr-3">{{ n.createdAt.toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' }) }}</span><span class="font-medium">{{ title(n) }}</span>
          <div v-if="!n.result" class="text-slate-600">送っています…</div>
          <div v-else>
            <span v-if="n.type !== 'test'" class="mr-3">端末 {{ n.result.sent }}台{{ n.result.failed ? `（届かなかった端末 ${n.result.failed}台）` : '' }}</span>
            <span v-if="n.result.error" class="error mr-3">{{ n.result.error }}</span>
            <span v-for="(c, i) in n.result.chats" :key="i" class="mr-3" :class="{ error: c.error }">{{ c.name }}: {{ c.error || '投稿しました' }}</span>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
