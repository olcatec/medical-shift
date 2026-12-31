<script setup lang="ts">
import { Bot, TriangleAlert } from '@lucide/vue'
import { onMounted, ref } from 'vue'
import { isPlanner, session } from '../session.ts'
import { useTask } from '../useTask.ts'

/** AIサービスから送られてきた人に、接続してよいかを尋ねる */
const { busy, error, run } = useTask()
const query = Object.fromEntries(new URLSearchParams(location.search))
const request = ref<{ clientHost: string; redirectHost: string; local: boolean } | null>(null)
async function send<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error_description ?? '接続を確認できませんでした。AIの画面からやり直してください')
  return body
}
onMounted(() => run(async () => { request.value = await send(`/oauth/request${location.search}`) }))
const decide = (allow: boolean) => run(async () => {
  const token = await session.user!.getIdToken()
  const { redirect } = await send<{ redirect: string }>('/oauth/decide', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ ...query, allow, facilityId: session.current!.facilityId }) })
  location.assign(redirect)
})
</script>

<template>
  <section class="card mx-auto mt-4 flex max-w-lg flex-col gap-3">
    <h1 class="flex items-center gap-2 text-xl font-bold"><Bot class="size-6 text-teal-800" />AIとの接続</h1>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template v-if="request">
      <p><strong>{{ request.clientHost }}</strong> が、{{ session.current!.facility.name }}のシフトに、あなたとして接続しようとしています。</p>
      <p v-if="request.local" class="rounded bg-amber-50 p-3 text-sm">このPCで動いているプログラムに接続を渡します。自分で始めた操作でなければ、許可しないでください。</p>
      <p v-else-if="request.redirectHost !== request.clientHost" class="text-sm">許可すると {{ request.redirectHost }} に戻ります。</p>
      <div class="text-sm">
        <p class="font-bold">AIができるようになること</p>
        <ul class="list-disc pl-5">
          <li>公開されたシフトを見る（全員の氏名を含みます）</li>
          <li v-if="session.current!.staffId">自分の希望を見て、出す</li>
          <template v-if="isPlanner"><li>スタッフの一覧、習熟度、全員の希望を見る</li><li>スタッフの希望を代わりに入れる</li><li>シフトの下書きを作り、直す（公開はできません）</li></template>
        </ul>
      </div>
      <p class="flex items-start gap-1.5 text-sm text-amber-900"><TriangleAlert class="mt-0.5 size-4 shrink-0" />氏名やシフトなどが、このAIサービスへ送られます。施設の決まりに従って使ってください</p>
      <p class="note">後から「AIとの接続」の画面で取り消せます</p>
      <div class="flex gap-2"><button class="btn-primary" :disabled="busy" @click="decide(true)">許可する</button><button class="btn" :disabled="busy" @click="decide(false)">許可しない</button></div>
    </template>
    <p v-else-if="busy" class="note">読み込み中…</p>
    <RouterLink v-else to="/" class="btn self-start">ホームへ</RouterLink>
  </section>
</template>
