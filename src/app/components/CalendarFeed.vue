<script setup lang="ts">
import { Check, Copy, Link2, RefreshCw, TriangleAlert, X } from '@lucide/vue'
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { isIos } from '../push.ts'
import { session, useCloud } from '../session.ts'
import { describeError, useTask } from '../useTask.ts'
import HelpTip from './HelpTip.vue'

/** 自分の予定をカレンダーに登録するURL。知っている人は誰でも読めるため、本人が作ったときだけ存在する */
const { access } = useCloud()
const uid = session.user!.uid, fid = session.current!.facilityId!
const { busy, error, run } = useTask()
const tokens = shallowRef<string[]>()
onUnmounted(access.watchCalendars(uid, fid, (t) => { tokens.value = t }, (e) => { error.value = describeError(e) }))
const url = computed(() => tokens.value?.length ? `${location.origin}/calendar/${tokens.value[0]}.ics` : '')
const copied = ref('')
const DEVICES = { iphone: 'iPhone', google: 'Google' }
const device = ref<keyof typeof DEVICES>(isIos() ? 'iphone' : 'google')
const copy = () => run(async () => { await navigator.clipboard.writeText(url.value); copied.value = url.value })
const create = () => run(() => access.renewCalendar(uid, fid, []))
const renew = () => { if (confirm('URLを作り直しますか？ 前のURLを登録したカレンダーは更新されなくなるので、新しいURLを登録し直してください。')) void run(() => access.renewCalendar(uid, fid, tokens.value!)) }
const stop = () => { if (confirm('自動更新をやめますか？ カレンダーに登録したものは、カレンダーの側でも消してください。')) void run(() => access.deleteCalendars(tokens.value!)) }
</script>

<template>
  <p v-if="error" class="error mb-2" role="alert">{{ error }}</p>
  <p v-if="!tokens" class="note">読み込み中…</p>
  <template v-else-if="!url">
    <p class="mb-3 text-sm">一度登録すれば、シフトの変更も自動で反映されます。</p>
    <button class="btn-primary" :disabled="busy" @click="create"><Link2 class="size-4" />登録用のURLを作る</button>
  </template>
  <template v-else>
    <div class="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="登録するカレンダー">
      <button v-for="(name, k) in DEVICES" :key="k" type="button" :class="device === k ? 'btn-primary' : 'btn'" :aria-pressed="device === k" @click="device = k">{{ name }}</button>
    </div>
    <ol class="steps">
      <li><div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <input class="input min-w-32 flex-1 text-sm" readonly :value="url" aria-label="登録用のURL" />
        <button class="btn" :disabled="busy" @click="copy"><component :is="copied === url ? Check : Copy" class="size-4" />{{ copied === url ? 'コピーしました' : 'コピー' }}</button></div></li>
      <template v-if="device === 'iphone'">
        <li><span>「カレンダー」アプリの下の「カレンダー」→「カレンダーを追加」→「照会カレンダーを追加」</span></li>
        <li><span>URLを貼り付けて登録</span></li>
      </template>
      <template v-else>
        <li><span><b>PCのブラウザ</b>でGoogleカレンダーを開く<br /><span class="text-slate-600">スマホのアプリからは登録できません</span></span></li>
        <li><span>左の「他のカレンダー」の「＋」→「URLで追加」に貼り付ける</span></li>
      </template>
    </ol>
    <p class="mt-3 flex items-center gap-1.5 text-sm font-medium text-red-800"><TriangleAlert class="size-4 shrink-0" />URLを知っている人は、誰でも予定を見られます。人に送らないでください</p>
    <p class="note mt-1 flex items-center">変更の反映に1日ほどかかることがあります
      <HelpTip about="反映の時期" end>反映の時期は、カレンダーのサービスが決めます。直前の変更は、このアプリで確かめてください。先々月から3か月先までの、公開されたシフトが入ります。</HelpTip></p>
    <div class="mt-3 flex flex-wrap gap-2"><button class="btn" :disabled="busy" @click="renew"><RefreshCw class="size-4" />URLを作り直す</button><button class="btn" :disabled="busy" @click="stop"><X class="size-4" />自動更新をやめる</button></div>
  </template>
</template>
