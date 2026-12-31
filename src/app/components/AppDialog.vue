<script setup lang="ts">
import { X } from '@lucide/vue'
import { onMounted, useId, useTemplateRef } from 'vue'

/** 画面の上に重ねる枠。出している間だけ置く（v-if） */
defineProps<{ title: string; /** シフト表を入れる幅にする */ wide?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const id = useId()
const dialog = useTemplateRef('dialog')
onMounted(() => dialog.value!.showModal())
</script>

<template>
  <dialog ref="dialog" class="m-auto w-[calc(100%-1rem)] rounded-xl p-4 backdrop:bg-black/30" :class="wide ? 'max-w-7xl' : 'max-w-md'" :aria-labelledby="id" @close="emit('close')">
    <div class="mb-3 flex items-start justify-between gap-2">
      <h2 :id="id" class="font-bold">{{ title }}</h2>
      <button type="button" class="-m-1 cursor-pointer rounded p-1 text-slate-500 hover:bg-slate-100 pointer-coarse:-m-2.5 pointer-coarse:p-2.5" aria-label="閉じる" @click="dialog!.close()"><X class="size-5" /></button>
    </div>
    <slot />
  </dialog>
</template>
