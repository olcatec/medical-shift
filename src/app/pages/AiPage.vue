<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import type { WithId } from '../../data/schema.ts'
import type { GrantDoc } from '../../mcp/oauth.ts'
import { desktop, type McpInfo } from '../desktop.ts'
import { hasAi, isAdmin, isPlanner, session, useCloud } from '../session.ts'
import { describeError, isChecked, resetCheck, useTask } from '../useTask.ts'

const { busy, error, run } = useTask()
const pc = !!desktop && session.mode === 'local'
const copied = ref('')
const copy = (text: string) => run(async () => { await navigator.clipboard.writeText(text); copied.value = text })

// PC版
const info = ref<McpInfo | null>(null)
if (pc) void run(async () => { info.value = await desktop!.mcpInfo() })
const setPc = (e: Event) => run(async () => { info.value = await desktop!.setMcp(isChecked(e)) }).then((ok) => { if (!ok) resetCheck(e, !!info.value?.on) })
const saved = ref(false)
const saveBundle = () => run(async () => { saved.value = await desktop!.saveMcpBundle() })
const config = computed(() => info.value && JSON.stringify({ mcpServers: { 'medical-shift': { command: info.value.command, args: info.value.args } } }, null, 2))

// クラウド版
const grants = shallowRef<WithId<GrantDoc>[]>([])
const allowed = computed(() => !!session.current?.facility.mcp)
const url = `${location.origin}/mcp`
if (!pc && session.user) onUnmounted(useCloud().access.watchGrants(session.user.uid, (g) => { grants.value = g }, (e) => { error.value = describeError(e) }))
const setCloud = (e: Event) => run(async () => {
  const on = isChecked(e)
  const current = session.current!
  await useCloud().access.setMcp(current.facilityId!, on)
  session.current = { ...current, facility: { ...current.facility, mcp: on } }
}).then((ok) => { if (!ok) resetCheck(e, allowed.value) })
const mine = computed(() => grants.value.filter((g) => g.facilityId === session.current?.facilityId))
const examples = computed(() => isPlanner.value
  ? ['来月の希望をまだ出していない人は？', '来月のシフトの下書きを作って、人が足りない日を教えて', '15日の田中さんと鈴木さんの当直を入れ替えて']
  : ['来月の私の当直はいつ？', '来月の5日と6日に、できれば休みたいと希望を出して', '12日は当直とオンコールの免除を希望したい'])
</script>

<template>
  <h1 v-if="!isPlanner" class="title">AIとの接続</h1>
  <p v-if="error" class="error mb-2" role="alert">{{ error }}</p>
  <p v-if="!hasAi">この病院では、AIとの接続は使えません。</p>
  <div v-else class="flex max-w-3xl flex-col gap-4">
    <section class="card" aria-label="接続の許可">
      <p class="mb-3">Claudeなど、MCPに対応したAIから、シフトについて尋ねたり、頼んだりできます。</p>
      <label v-if="pc && info" class="flex items-center gap-2 font-bold"><input type="checkbox" class="size-5" :checked="info.on" :disabled="busy" @change="setPc" />このPCのAIからの接続を許可する</label>
      <label v-else-if="isAdmin" class="flex items-center gap-2 font-bold"><input type="checkbox" class="size-5" :checked="allowed" :disabled="busy" @change="setCloud" />この病院のメンバー全員に、AIとの接続を許可する</label>
      <ul class="note mt-3 list-disc pl-5">
        <li>AIに尋ねた内容に応じて、氏名、シフト、希望、習熟度などが、そのAIサービスへ送られます。施設の決まりを確かめてから使ってください。</li>
        <li>AIができるのは、{{ pc || isPlanner ? '閲覧、希望の入力、下書きの作成と手直しまでです。公開、削除、設定の変更はできません' : '公開シフトの閲覧と、自分の希望の提出だけです' }}。</li>
        <li v-if="!pc">AIは、接続した本人の権限の範囲でだけ動きます。{{ isAdmin ? 'スタッフは、公開シフトの閲覧と自分の希望の提出だけができます。許可を外すと、すぐに全員が使えなくなります。' : '' }}</li>
      </ul>
    </section>

    <template v-if="pc && info?.on">
      <section class="card" aria-label="つなぎ方">
        <h2 class="mb-2 font-bold">Claude Desktop につなぐ</h2>
        <ol class="mb-3 list-decimal pl-5 text-sm"><li>下のボタンでファイルを保存します。</li><li>Claude Desktopの「設定」→「拡張機能」を開き、保存したファイルを入れます。</li></ol>
        <button class="btn-primary" :disabled="busy" @click="saveBundle">接続用のファイルを保存</button>
        <span v-if="saved" class="note ml-2" role="status">保存しました</span>
        <h2 class="mb-2 mt-5 font-bold">ほかのAIにつなぐ</h2>
        <p class="note mb-2">MCPサーバーの設定に、次の内容を加えます。</p>
        <pre class="mb-2 overflow-x-auto rounded bg-slate-50 p-2 text-xs" aria-label="設定の内容">{{ config }}</pre>
        <button class="btn" @click="copy(config!)">{{ copied === config ? 'コピーしました' : 'コピー' }}</button>
        <p class="note mt-3">このアプリを開いている間だけ使えます。</p>
      </section>
    </template>

    <template v-if="!pc && allowed">
      <section class="card" aria-label="つなぎ方">
        <h2 class="mb-2 font-bold">つなぎ方</h2>
        <ol class="mb-3 list-decimal pl-5 text-sm">
          <li>AIの設定で、カスタムコネクタ（MCPサーバー）の追加を選びます。Claudeでは「設定」→「コネクタ」にあります。</li>
          <li>次のURLを入れます。</li><li>開いた画面でログインし、「許可する」を押します。</li></ol>
        <div class="flex flex-wrap gap-2"><input class="input min-w-48 flex-1 text-sm" readonly :value="url" aria-label="接続先のURL" /><button class="btn" @click="copy(url)">{{ copied === url ? 'コピーしました' : 'コピー' }}</button></div>
      </section>
      <section class="card" aria-label="接続中のAI">
        <h2 class="mb-2 font-bold">自分が接続しているAI</h2>
        <p v-if="mine.length === 0" class="note">ありません。</p>
        <div v-for="g in mine" :key="g.id" class="flex flex-wrap items-center gap-2 py-1 text-sm"><span class="flex-1">{{ g.clientHost }}<span class="note ml-2">{{ g.createdAt.toLocaleDateString('ja-JP') }} に許可</span></span>
          <button class="btn" :disabled="busy" @click="run(() => useCloud().access.deleteGrant(g.id))">取り消す</button></div>
      </section>
    </template>

    <section v-if="pc ? info?.on : allowed" class="card" aria-label="頼み方の例"><h2 class="mb-2 font-bold">頼み方の例</h2><ul class="list-disc pl-5 text-sm"><li v-for="e in examples" :key="e">{{ e }}</li></ul></section>
  </div>
</template>
