<script setup lang="ts">
import { disablePush, enablePush, push } from '../push.ts'
import { session } from '../session.ts'
import { useTask } from '../useTask.ts'

const { busy, error, run } = useTask()
</script>

<template>
  <section v-if="push.state !== 'none' || push.install" class="card" aria-label="この端末での通知">
    <h2 class="mb-2 font-bold">通知</h2>
    <template v-if="push.state === 'on'">
      <p class="mb-2 text-sm">シフトの公開、自分の予定の変更、希望の募集と締切を、この端末に知らせます。</p>
      <button class="btn" :disabled="busy" @click="run(disablePush)">通知を止める</button>
    </template>
    <template v-else-if="push.state === 'off'">
      <p class="mb-2 text-sm">シフトの公開、自分の予定の変更、希望の募集と締切を、この端末で受け取れます。</p>
      <button class="btn-primary" :disabled="busy" @click="run(() => enablePush(session.user!))">通知を受け取る</button>
    </template>
    <p v-else-if="push.state === 'denied'" class="text-sm">このブラウザで通知を拒否しています。受け取るには、ブラウザのサイトの設定で、通知を許可してから開き直してください。</p>
    <p v-else-if="push.state === 'ios'" class="text-sm">iPhoneとiPadでは、共有ボタンから「ホーム画面に追加」を選び、追加したアイコンから開くと、通知を受け取れます。</p>
    <p v-if="push.install" class="mt-3"><button class="btn" @click="run(push.install)">アプリとしてこの端末に追加</button></p>
    <p v-if="error" class="error mt-2" role="alert">{{ error }}</p>
  </section>
</template>
