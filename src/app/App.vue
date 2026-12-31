<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { installUpdate, update } from './update.ts'
import { useTask } from './useTask.ts'
import FacilityPicker from './pages/FacilityPicker.vue'
import LoginPage from './pages/LoginPage.vue'
import BackupList from './components/BackupList.vue'
import { desktop } from './desktop.ts'
import { hasAi, hasNotify, isAdmin, isKeeper, isPlanner, leaveDemo, leaveFacility, logOut, session, useCloud } from './session.ts'

const route = useRoute()
const SOURCE_URL = 'https://github.com/olcatec/medical-shift'
const sourceUrl = computed(() => (session.mode === 'cloud' && session.phase !== 'loading' && session.phase !== 'failed' && useCloud().config.sourceUrl) || SOURCE_URL)
const allowed = computed(() =>
  route.meta.needs === 'admin' ? isAdmin.value : route.meta.needs === 'keeper' ? isKeeper.value : route.meta.needs === 'planner' ? isPlanner.value : true)

const updating = useTask()

// 保存がサーバーに届く前に画面を閉じると、変更が失われる
const unsent = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => session.pending > 0, (waiting) => {
  clearTimeout(timer)
  if (waiting) timer = setTimeout(() => { unsent.value = true }, 3000)
  else unsent.value = false
})
addEventListener('beforeunload', (e) => { if (session.pending > 0) e.preventDefault() })
</script>

<template>
  <div class="min-h-screen bg-slate-50 text-slate-900">
    <header class="print:hidden flex flex-wrap items-center gap-4 border-b border-slate-200 bg-white px-4 py-3">
      <RouterLink to="/" class="font-bold text-teal-800">ホーム</RouterLink>
      <template v-if="session.current && !session.current.facility.suspended">
        <span v-if="session.current.facility.name">{{ session.current.facility.name }}</span>
        <nav class="flex flex-wrap gap-4 text-sm">
          <RouterLink to="/shifts" active-class="font-bold">公開シフト</RouterLink>
          <RouterLink v-if="session.current.staffId" to="/my-requests" active-class="font-bold">自分の希望</RouterLink>
          <RouterLink v-if="isPlanner" to="/schedule" active-class="font-bold">シフト作成</RouterLink>
          <RouterLink v-if="isPlanner" to="/requests" active-class="font-bold">休暇希望</RouterLink>
          <RouterLink v-if="isPlanner" to="/staff" active-class="font-bold">スタッフ</RouterLink>
          <RouterLink v-if="isPlanner" to="/affinities" active-class="font-bold">相性</RouterLink>
          <RouterLink v-if="isPlanner" to="/settings" active-class="font-bold">設定</RouterLink>
          <RouterLink v-if="isAdmin" to="/members" active-class="font-bold">メンバーと招待</RouterLink>
          <RouterLink v-if="isKeeper" to="/data" active-class="font-bold">データ</RouterLink>
          <RouterLink v-if="hasNotify && isPlanner" to="/notify" active-class="font-bold">通知</RouterLink>
          <RouterLink v-if="hasAi" to="/ai" active-class="font-bold">AIとの接続</RouterLink>
        </nav>
      </template>
      <div v-if="session.demo" class="ml-auto flex items-center gap-2 text-sm"><span>デモ（入力した内容は保存されません）</span><button class="btn" @click="leaveDemo">デモを終える</button></div>
      <div v-else-if="session.user" class="ml-auto flex items-center gap-2 text-sm">
        <button v-if="session.current && (session.memberships?.length ?? 0) > 1" class="btn" @click="leaveFacility">病院を切り替え</button>
        <span class="hidden sm:inline">{{ session.user.displayName || session.user.email }}</span>
        <button class="btn" @click="logOut">ログアウト</button>
      </div>
    </header>
    <p v-if="unsent" class="bg-amber-100 px-4 py-2 text-sm print:hidden" role="alert">変更をまだ送信できていません。通信を確認し、送信が終わるまでこの画面を閉じないでください。</p>
    <p v-if="update?.state.status === 'ready' && !route.path.startsWith('/data')" class="flex flex-wrap items-center gap-3 bg-teal-50 px-4 py-2 text-sm print:hidden" role="status">
      新しい版（{{ update.state.version }}）の準備ができました。
      <button class="btn" :disabled="updating.busy.value" @click="updating.run(installUpdate)">更新して開き直す</button>
      <span v-if="updating.error.value" class="error">{{ updating.error.value }}</span>
    </p>
    <main class="mx-auto max-w-7xl p-4">
      <RouterView v-if="route.meta.public" />
      <p v-else-if="session.phase === 'loading'" class="note">読み込み中…</p>
      <template v-else-if="session.phase === 'failed'">
        <p class="error" role="alert">開けませんでした: {{ session.error }}</p>
        <section v-if="desktop" class="card mt-4" aria-label="自動バックアップ">
          <h2 class="mb-2 font-bold">自動バックアップから戻す</h2>
          <BackupList />
        </section>
      </template>
      <LoginPage v-else-if="session.phase === 'signed-out'" />
      <RouterView v-else-if="route.meta.outside" />
      <FacilityPicker v-else-if="!session.current" />
      <p v-else-if="session.current.facility.suspended">この病院の利用は停止されています。運営者にお問い合わせください。</p>
      <p v-else-if="!allowed">このページを開く権限がありません。</p>
      <RouterView v-else :key="session.current.facilityId ?? (session.demo ? 'demo' : 'local')" />
    </main>
    <footer class="px-4 pb-4 text-center text-xs text-slate-500 print:hidden">medical-shift（AGPL-3.0）・<a :href="sourceUrl" target="_blank" rel="noreferrer" class="underline">ソースコード</a>・<a href="/licenses.txt" target="_blank" class="underline">使用しているソフトウェア</a></footer>
  </div>
</template>
