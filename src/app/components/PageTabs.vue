<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { isActive, navItems } from '../nav.ts'
import WaitingBadge from './WaitingBadge.vue'

/** 「スタッフ」「設定」にまとめた画面の、見出しと切り替え */
const route = useRoute()
const group = computed(() => navItems.value.find((i) => i.tabs && isActive(i, route.path)))
</script>

<template>
  <div v-if="group" class="mb-4 print:hidden">
    <h1 class="mb-3 text-xl font-bold">{{ group.label }}</h1>
    <nav v-if="group.tabs!.length > 1" class="flex flex-wrap gap-1.5" :aria-label="`${group.label}の切り替え`">
      <RouterLink v-for="t in group.tabs" :key="t.to" :to="t.to" class="page-tab" :aria-current="isActive(t, route.path) ? 'page' : undefined">{{ t.label }}<WaitingBadge :count="t.waiting" /></RouterLink>
    </nav>
  </div>
</template>
