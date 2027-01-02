<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { LogOut } from '@lucide/vue'
import { watchWaiting } from './nav.ts'
import { installUpdate, update } from './update.ts'
import { useMedia } from './useMedia.ts'
import { useTask } from './useTask.ts'
import FacilityPicker from './pages/FacilityPicker.vue'
import LoginPage from './pages/LoginPage.vue'
import LoginButton from './components/LoginButton.vue'
import AppNav from './components/AppNav.vue'
import PageTabs from './components/PageTabs.vue'
import BackupList from './components/BackupList.vue'
import { desktop } from './desktop.ts'
import { isAdmin, isKeeper, isPlanner, leaveDemo, leaveFacility, logOut, session, useCloud } from './session.ts'

const route = useRoute()
const SOURCE_URL = 'https://github.com/olcatec/medical-shift'
const sourceUrl = computed(() => (session.mode === 'cloud' && session.phase !== 'loading' && session.phase !== 'failed' && useCloud().config.sourceUrl) || SOURCE_URL)
const allowed = computed(() =>
  route.meta.needs === 'admin' ? isAdmin.value : route.meta.needs === 'keeper' ? isKeeper.value : route.meta.needs === 'planner' ? isPlanner.value : true)

/** 病院の中の画面。メニューを出す */
const inside = computed(() => !!session.current && !session.current.facility.suspended)
watchWaiting()

const LandingPage = defineAsyncComponent(() => import('./pages/LandingPage.vue'))
/** ホーム画面に追加したアプリ。使っている人だけなので、紹介は出さない */
const installed = useMedia('(display-mode: standalone)')
/** 初めて来た人に見せる紹介ページ。期限が切れた人や、ログインを選んだ人（/?login）には、ログイン画面を出す */
const landing = computed(() => session.phase === 'signed-out' && route.path === '/' && !('login' in route.query) && !session.expired && !installed.value && !!useCloud().config.landing)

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
  <div class="min-h-screen bg-slate-50 text-slate-900 md:flex print:block">
    <AppNav v-if="inside" />
    <div class="min-w-0 flex-1" :class="{ 'max-md:pb-[calc(4rem+env(safe-area-inset-bottom))] print:pb-0': inside }">
      <p v-if="session.demo" class="flex items-center justify-between gap-2 bg-amber-100 px-4 py-2 text-sm print:hidden"><span>デモ（入力した内容は保存されません）</span><button class="btn shrink-0" @click="leaveDemo">デモを終える</button></p>
      <header v-if="!inside" class="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 text-sm print:hidden">
        <RouterLink to="/" class="text-base font-bold text-teal-800">シフト作成</RouterLink>
        <LoginButton v-if="landing" class="ml-auto" />
        <template v-if="session.user && !session.demo">
          <span class="ml-auto hidden truncate sm:inline">{{ session.user.displayName || session.user.email }}</span>
          <button v-if="session.current && (session.memberships?.length ?? 0) > 1" class="btn max-sm:ml-auto" @click="leaveFacility">病院を切り替え</button>
          <button class="btn" :class="{ 'max-sm:ml-auto': !session.current }" @click="logOut"><LogOut class="size-4" />ログアウト</button>
        </template>
      </header>
      <p v-if="unsent" class="bg-amber-100 px-4 py-2 text-sm print:hidden" role="alert">変更をまだ送信できていません。通信を確認し、送信が終わるまでこの画面を閉じないでください。</p>
      <p v-if="update?.state.status === 'ready' && !route.path.startsWith('/data')" class="flex flex-wrap items-center gap-3 bg-teal-50 px-4 py-2 text-sm print:hidden" role="status">
        新しい版（{{ update.state.version }}）の準備ができました。
        <button class="btn" :disabled="updating.busy.value" @click="updating.run(installUpdate)">更新して開き直す</button>
        <span v-if="updating.error.value" class="error">{{ updating.error.value }}</span>
      </p>
      <main v-if="landing"><LandingPage /></main>
      <main v-else class="mx-auto max-w-7xl p-4">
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
        <template v-else>
          <PageTabs />
          <RouterView :key="session.current.facilityId ?? (session.demo ? 'demo' : 'local')" />
        </template>
      </main>
      <footer class="px-4 pb-4 text-center text-xs text-slate-500 print:hidden" :class="{ 'pt-4': landing }">medical-shift（AGPL-3.0）・<a :href="sourceUrl" target="_blank" rel="noreferrer" class="underline">ソースコード</a>・<a href="/licenses.txt" target="_blank" class="underline">ライセンス</a></footer>
    </div>
  </div>
</template>
