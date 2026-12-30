<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from 'vue'

defineProps<{ errors: number; version: number; busy: boolean; /** 前の版から予定が変わる人。最初の公開では null */ changed: string[] | null; /** スタッフに知らせられるか */ canNotify: boolean }>()
const emit = defineEmits<{ publish: [note: string, notify: boolean]; close: [] }>()
const dialog = useTemplateRef('dialog')
onMounted(() => dialog.value!.showModal())
const note = ref('')
const notify = ref(true)
</script>

<template>
  <dialog ref="dialog" class="m-auto w-full max-w-md rounded-lg p-4 backdrop:bg-black/30" aria-labelledby="publish-title" @close="emit('close')">
    <h2 id="publish-title" class="mb-3 font-bold">第{{ version }}版として公開</h2>
    <form class="flex flex-col gap-4" @submit.prevent="emit('publish', note.trim(), canNotify && notify)">
      <p v-if="errors" class="rounded bg-red-50 p-2 text-sm font-bold text-red-800" role="alert">必ず守る条件の違反が{{ errors }}件あります。このまま公開しますか？</p>
      <p v-if="changed" class="text-sm">{{ changed.length ? `予定が変わる人（${changed.length}名）: ${changed.join('、')}` : '予定が変わる人はいません。' }}</p>
      <label class="flex flex-col gap-1 text-sm">変更の内容や連絡（任意。スタッフにも見えます）
        <input v-model="note" class="input" maxlength="100" /></label>
      <label v-if="canNotify" class="flex items-center gap-2 text-sm"><input v-model="notify" type="checkbox" class="size-5" />{{ changed ? '予定が変わる人に通知する' : 'スタッフに通知する' }}</label>
      <div class="flex gap-2"><button class="btn-primary" :disabled="busy">公開する</button><button type="button" class="btn" @click="emit('close')">やめる</button></div>
    </form>
  </dialog>
</template>
