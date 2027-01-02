<script setup lang="ts">
import { signInWithCustomToken } from 'firebase/auth'
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { receive } from '../handoff.ts'
import { isIos } from '../push.ts'
import { session, useCloud } from '../session.ts'

/** ログインの受け口。相手のサイトが、合鍵を付けて戻す */
const router = useRouter()
const { token, back } = receive()
const failed = ref(!token)

// 前のログインの確認が終わってから入る。途中で入ると、新しいログインまで外れることがある
if (token) {
  const stop = watch(() => session.phase, async (phase) => {
    if (phase === 'loading') return
    queueMicrotask(() => stop())
    try {
      await signInWithCustomToken(useCloud().auth, token)
      await router.replace(back)
    } catch (e) {
      console.error(e)
      failed.value = true
    }
  }, { immediate: true })
}
</script>

<template>
  <p v-if="!failed" class="note" role="status">ログインしています…</p>
  <section v-else class="card mx-auto mt-8 flex max-w-sm flex-col gap-3">
    <h1 class="title">ログインできませんでした</h1>
    <p v-if="isIos()">ホーム画面に追加したアプリからは、ログインできないことがあります。その場合は、Safariで開いてください。</p>
    <RouterLink :to="back" class="btn-primary">もう一度ログインする</RouterLink>
  </section>
</template>
