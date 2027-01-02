import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import { desktop } from './desktop.ts'

declare module 'vue-router' {
  interface RouteMeta {
    /** ログインなしで開ける */
    public?: boolean
    /** 病院に所属していなくても開ける */
    outside?: boolean
    needs?: 'planner' | 'admin' | 'keeper'
  }
}

export const router = createRouter({
  history: desktop ? createWebHashHistory() : createWebHistory(),
  // 前の画面で下へ送った位置を引き継がない。「戻る」では元の位置に戻す
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes: [
    { path: '/', component: () => import('./pages/HomePage.vue') },
    { path: '/setup', component: () => import('./pages/SetupPage.vue'), meta: { needs: 'planner' } },
    { path: '/settings', component: () => import('./pages/SettingsPage.vue'), meta: { needs: 'planner' } },
    { path: '/schedule/:month?', component: () => import('./pages/SchedulePage.vue'), props: true, meta: { needs: 'planner' } },
    { path: '/shifts/:month?', component: () => import('./pages/ShiftsPage.vue'), props: true },
    { path: '/requests', component: () => import('./pages/RequestsPage.vue'), meta: { needs: 'planner' } },
    { path: '/affinities', component: () => import('./pages/AffinitiesPage.vue'), meta: { needs: 'planner' } },
    { path: '/my-requests/:month?', component: () => import('./pages/MyRequestsPage.vue'), props: true },
    { path: '/staff', component: () => import('./pages/StaffPage.vue'), meta: { needs: 'planner' } },
    { path: '/skills', component: () => import('./pages/SkillsPage.vue'), meta: { needs: 'planner' } },
    { path: '/members', component: () => import('./pages/MembersPage.vue'), meta: { needs: 'admin' } },
    { path: '/data', component: () => import('./pages/DataPage.vue'), meta: { needs: 'keeper' } },
    { path: '/notify', component: () => import('./pages/NotifyPage.vue'), meta: { needs: 'planner' } },
    { path: '/ai', component: () => import('./pages/AiPage.vue') },
    { path: '/connect', component: () => import('./pages/ConnectPage.vue') },
    { path: '/join/:facilityId/:code', component: () => import('./pages/JoinPage.vue'), props: true, meta: { outside: true } },
    { path: '/start/:facilityId/:code', component: () => import('./pages/StartPage.vue'), props: true, meta: { outside: true } },
    { path: '/auth/callback', component: () => import('./pages/CallbackPage.vue'), meta: { public: true } },
    { path: '/contact', component: () => import('./pages/ContactPage.vue'), meta: { public: true } },
    { path: '/demo', component: () => import('./pages/DemoPage.vue'), meta: { public: true } },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
})
