<script setup lang="ts">
import { LoaderCircle } from '@lucide/vue'

/** 自動作成の進み具合 */
defineProps<{ seconds: number; /** 表がまだないとき、広く出す */ large: boolean }>()
const emit = defineEmits<{ cancel: [] }>()
</script>

<template>
  <section class="card mb-3 flex flex-wrap items-center gap-3 print:hidden" :class="{ 'flex-col py-10 text-center': large }" aria-label="自動作成の進み具合">
    <LoaderCircle class="shrink-0 animate-spin text-teal-700 motion-reduce:animate-none" :class="large ? 'size-8' : 'size-5'" />
    <p role="status"><b>シフトを作成中…</b> <span aria-hidden="true">{{ seconds }}秒</span></p>
    <p class="note">30名で約30秒。この画面のままお待ちください</p>
    <button type="button" class="btn" :class="{ 'ml-auto': !large }" @click="emit('cancel')">中止</button>
  </section>
</template>
