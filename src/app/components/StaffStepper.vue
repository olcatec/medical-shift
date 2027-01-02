<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'

/** スタッフを1人選ぶ。前後の人へも進める */
const props = defineProps<{ options: { id: string; label: string }[] }>()
const id = defineModel<string>({ required: true })
const at = (n: number) => props.options[props.options.findIndex((o) => o.id === id.value) + n]
const move = (n: number) => { id.value = at(n)?.id ?? id.value }
</script>

<template>
  <div class="flex items-center gap-2">
    <button type="button" class="btn px-2" aria-label="前の人" :disabled="!at(-1)" @click="move(-1)"><ChevronLeft class="size-4.5" /></button>
    <select v-model="id" class="input min-w-0 flex-1 pointer-coarse:min-h-11" aria-label="希望を入れる人"><option v-for="o in options" :key="o.id" :value="o.id">{{ o.label }}</option></select>
    <button type="button" class="btn px-2" aria-label="次の人" :disabled="!at(1)" @click="move(1)"><ChevronRight class="size-4.5" /></button>
  </div>
</template>
