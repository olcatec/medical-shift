<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { session, useCloud } from '../session.ts'
import { describeError, useTask } from '../useTask.ts'

/** 自分の予定をカレンダーに登録するURL。知っている人は誰でも読めるため、本人が作ったときだけ存在する */
const { access } = useCloud()
const uid = session.user!.uid, fid = session.current!.facilityId!
const { busy, error, run } = useTask()
const tokens = shallowRef<string[]>()
onUnmounted(access.watchCalendars(uid, fid, (t) => { tokens.value = t }, (e) => { error.value = describeError(e) }))
const url = computed(() => tokens.value?.length ? `${location.origin}/calendar/${tokens.value[0]}.ics` : '')
const copied = ref('')
const copy = () => run(async () => { await navigator.clipboard.writeText(url.value); copied.value = url.value })
const create = () => run(() => access.renewCalendar(uid, fid, []))
const renew = () => { if (confirm('URLを作り直しますか？ 前のURLを登録したカレンダーは更新されなくなるので、新しいURLを登録し直してください。')) void run(() => access.renewCalendar(uid, fid, tokens.value!)) }
const stop = () => { if (confirm('自動更新をやめますか？ カレンダーに登録したものは、カレンダーの側でも消してください。')) void run(() => access.deleteCalendars(tokens.value!)) }
</script>

<template>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <p v-if="!tokens" class="note">読み込み中…</p>
  <template v-else-if="!url">
    <p class="my-1">登録用のURLを一度カレンダーに登録すると、公開されたシフトとその変更が、あとから反映されます。</p>
    <button class="btn-primary" :disabled="busy" @click="create">登録用のURLを作る</button>
  </template>
  <template v-else>
    <p class="my-1 font-medium text-red-800">このURLを知っている人は、誰でもあなたの予定を見られます。人に送らないでください。</p>
    <div class="flex flex-wrap items-center gap-2">
      <input class="input min-w-48 flex-1 text-sm" readonly :value="url" aria-label="登録用のURL" />
      <button class="btn-primary" :disabled="busy" @click="copy">{{ copied === url ? 'コピーしました' : 'コピー' }}</button>
    </div>
    <ul class="mt-2 list-disc pl-5">
      <li><span class="font-medium">Googleカレンダー</span>: PCのブラウザで開き、左の「他のカレンダー」の「＋」→「URLで追加」に貼り付けます。スマホのアプリからは登録できませんが、登録したものは同じアカウントのスマホでも見られます。</li>
      <li><span class="font-medium">iPhone</span>: 「カレンダー」アプリの下の「カレンダー」→「カレンダーを追加」→「照会カレンダーを追加」に貼り付けます。</li>
    </ul>
    <p class="note mt-2">反映の時期はカレンダーのサービスが決めるため、1日ほどかかることもあります。直前の変更は、このアプリで確かめてください。先々月から3か月先までの、公開されたシフトが入ります。</p>
    <div class="mt-2 flex gap-2"><button class="btn" :disabled="busy" @click="renew">URLを作り直す</button><button class="btn" :disabled="busy" @click="stop">自動更新をやめる</button></div>
  </template>
</template>
