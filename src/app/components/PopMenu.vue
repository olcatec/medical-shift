<script setup lang="ts">
import { onUnmounted, ref, useId, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'

/** 押すと開く小さな枠。外を押す、Escキー、画面の移動で閉じる */
defineProps<{ /** 文字のないボタンの読み上げ名 */ label?: string; buttonClass?: string; /** 開く位置と幅。画面からはみ出さないように選ぶ */ panelClass?: string }>()
defineOptions({ inheritAttrs: false })
const id = useId()
const open = ref(false)
const root = useTemplateRef('root'), button = useTemplateRef('button')
const route = useRoute()
const inside = (t: EventTarget | null) => t instanceof Node && !!root.value?.contains(t)

const onPointer = (e: Event) => { if (!inside(e.target)) open.value = false }
const stop = () => document.removeEventListener('pointerdown', onPointer)
onUnmounted(stop)
watch(() => route.fullPath, () => { open.value = false })
watch(open, (v) => {
  stop()
  if (v) document.addEventListener('pointerdown', onPointer)
})
const onFocusOut = (e: FocusEvent) => { if (e.relatedTarget && !inside(e.relatedTarget)) open.value = false }
const onEscape = () => { if (open.value) { open.value = false; button.value?.focus() } }
const onPick = (e: MouseEvent) => { if ((e.target as Element).closest('a, button')) open.value = false }
</script>

<template>
  <div ref="root" class="relative" v-bind="$attrs" @focusout="onFocusOut" @keydown.esc="onEscape">
    <button ref="button" type="button" :class="buttonClass" :aria-label="label" :aria-expanded="open" :aria-controls="open ? id : undefined" @click="open = !open"><slot name="button" /></button>
    <div v-if="open" :id="id" class="absolute z-50 rounded-lg border border-slate-200 bg-white text-left text-sm font-normal text-slate-900 shadow-lg" :class="panelClass" @click="onPick"><slot /></div>
  </div>
</template>
