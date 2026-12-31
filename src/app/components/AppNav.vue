<script setup lang="ts">
import { CircleUserRound, Ellipsis } from '@lucide/vue'
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { isActive, navItems } from '../nav.ts'
import { session } from '../session.ts'
import AccountMenu from './AccountMenu.vue'
import PopMenu from './PopMenu.vue'
import WaitingBadge from './WaitingBadge.vue'

/** PCでは左、スマホでは下に出すメニュー。シフト表の幅を残すため、広い画面でだけ文字を横に並べる */
const route = useRoute()
const current = (active: boolean) => (active ? 'page' : undefined)
const main = computed(() => navItems.value.filter((i) => i.short))
const more = computed(() => navItems.value.filter((i) => !i.short))
const inMore = computed(() => more.value.some((i) => isActive(i, route.path)))
const hasMore = computed(() => more.value.length > 0 || !!session.user)
</script>

<template>
  <div class="sticky top-0 z-40 hidden h-screen w-20 shrink-0 flex-col border-r border-slate-200 bg-white p-1.5 md:flex 2xl:w-44 2xl:p-2 print:hidden">
    <p class="hidden truncate px-2 py-2 font-bold 2xl:block">{{ session.current?.facility.name }}</p>
    <nav class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" aria-label="メニュー">
      <RouterLink v-for="i in navItems" :key="i.to" :to="i.to" class="rail-item" :aria-current="current(isActive(i, route.path))">
        <component :is="i.icon" class="size-5 shrink-0" /><span>{{ i.label }}</span>
        <WaitingBadge :count="i.waiting" class="absolute right-1 top-1 2xl:static 2xl:ml-auto" />
      </RouterLink>
    </nav>
    <PopMenu v-if="session.user" button-class="rail-item w-full" panel-class="bottom-0 left-full ml-2 w-60">
      <template #button><CircleUserRound class="size-5 shrink-0" /><span>アカウント</span></template>
      <AccountMenu />
    </PopMenu>
  </div>

  <div class="fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
    <nav class="contents" aria-label="メニュー">
      <RouterLink v-for="i in main" :key="i.to" :to="i.to" class="tab-item" :aria-current="current(isActive(i, route.path))"><component :is="i.icon" class="size-5" />{{ i.short }}</RouterLink>
    </nav>
    <PopMenu v-if="hasMore" class="flex flex-1" :button-class="`tab-item${inMore ? ' tab-item-active' : ''}`" panel-class="bottom-full right-2 mb-2 w-60 divide-y divide-slate-200">
      <template #button><Ellipsis class="size-5" />その他<WaitingBadge :count="more.reduce((n, i) => n + (i.waiting ?? 0), 0)" class="absolute left-1/2 top-0.5 ml-2" /></template>
      <nav v-if="more.length" class="p-2" aria-label="その他のメニュー">
        <RouterLink v-for="i in more" :key="i.to" :to="i.to" class="menu-item" :aria-current="current(isActive(i, route.path))"><component :is="i.icon" class="size-4.5" />{{ i.label }}<WaitingBadge :count="i.waiting" class="ml-auto" /></RouterLink>
      </nav>
      <AccountMenu />
    </PopMenu>
  </div>
</template>
