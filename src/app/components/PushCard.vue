<script setup lang="ts">
import { BellOff, BellRing, Smartphone } from '@lucide/vue'
import { disablePush, enablePush, push } from '../push.ts'
import { session } from '../session.ts'
import { useTask } from '../useTask.ts'
import HelpTip from './HelpTip.vue'

const { busy, error, run } = useTask()
</script>

<template>
  <section v-if="push.state !== 'none' || push.install" class="card flex flex-col gap-2 px-4 py-3" aria-label="この端末での通知">
    <div class="flex flex-wrap items-center gap-2">
      <component :is="push.state === 'on' ? BellRing : BellOff" class="size-5 shrink-0" :class="push.state === 'on' ? 'text-teal-800' : 'text-slate-500'" />
      <h2 class="font-bold">通知</h2>
      <HelpTip about="通知">シフトの公開、自分の予定の変更、希望の募集と締切を、この端末に知らせます。</HelpTip>
      <button v-if="push.state === 'on'" class="btn ml-auto" :disabled="busy" @click="run(disablePush)">通知を止める</button>
      <button v-else-if="push.state === 'off'" class="btn-primary ml-auto" :disabled="busy" @click="run(() => enablePush(session.user!))">通知を受け取る</button>
      <span v-else-if="push.state === 'denied'" class="badge badge-warn ml-auto">ブラウザで拒否中</span>
    </div>
    <p v-if="push.state === 'denied'" class="note">ブラウザのサイトの設定で通知を許可し、開き直してください。</p>
    <p v-else-if="push.state === 'ios'" class="note">共有ボタン →「ホーム画面に追加」をして、追加したアイコンから開くと使えます。</p>
    <button v-if="push.install" class="btn self-start" @click="run(push.install)"><Smartphone class="size-4" />アプリとしてこの端末に追加</button>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
