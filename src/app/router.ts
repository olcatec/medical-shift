import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import { desktop } from './desktop.ts'

declare module 'vue-router' {
  interface RouteMeta {
    /** ログインなしで開ける */
    public?: boolean
    /** 病院に所属していなくても開ける */
    outside?: boolean
    needs?: 'planner' | 'admin'
  }
}

export const router = createRouter({
  history: desktop ? createWebHashHistory() : createWebHistory(),
  routes: [
    { path: '/', component: () => import('./pages/HomePage.vue') },
    { path: '/staff', component: () => import('./pages/StaffPage.vue'), meta: { needs: 'planner' } },
    { path: '/members', component: () => import('./pages/MembersPage.vue'), meta: { needs: 'admin' } },
    { path: '/join/:facilityId/:code', component: () => import('./pages/JoinPage.vue'), props: true, meta: { outside: true } },
    { path: '/demo', component: () => import('./pages/DemoPage.vue'), meta: { public: true } },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
})
