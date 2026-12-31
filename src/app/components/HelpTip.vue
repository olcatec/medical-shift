<script setup lang="ts">
import { CircleHelp } from '@lucide/vue'
import PopMenu from './PopMenu.vue'

/** 「？」を押すと出る説明。間違えると困る注意は、ここに入れずに画面へ出す */
defineProps<{ /** 何の説明か */ about: string; /** 画面の右側に置くとき、左へ開く */ end?: boolean }>()
</script>

<template>
  <PopMenu :label="`${about}の説明`" class="inline-block align-middle font-normal" button-class="flex cursor-pointer rounded-full p-1 text-slate-500 hover:text-teal-800 pointer-coarse:p-2.5" :panel-class="`p-3 leading-relaxed max-md:fixed! max-md:inset-x-4 max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:top-full md:mt-1 md:w-72 ${end ? 'md:right-0' : 'md:left-0'}`">
    <template #button><CircleHelp class="size-4.5" /></template>
    <slot />
  </PopMenu>
</template>
