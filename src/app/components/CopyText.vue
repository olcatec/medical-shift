<script setup lang="ts">
import { ref, watch } from 'vue'
import { useTask } from '../useTask.ts'

/** スタッフに送る案内文。施設ごとに使っている連絡手段へ貼り付ける */
const props = defineProps<{ text: string }>()
const { error, run } = useTask()
const copied = ref(false)
watch(() => props.text, () => { copied.value = false })
const copy = () => run(async () => { await navigator.clipboard.writeText(props.text); copied.value = true })
</script>

<template>
  <pre class="mb-2 whitespace-pre-wrap rounded bg-slate-50 p-2 font-sans text-sm" aria-label="案内文">{{ text }}</pre>
  <button type="button" class="btn" @click="copy">{{ copied ? 'コピーしました' : '案内文をコピー' }}</button>
  <span v-if="error" class="error ml-2" role="alert">{{ error }}</span>
</template>
