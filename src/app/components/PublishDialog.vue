<script setup lang="ts">
import { Send } from '@lucide/vue'
import { ref } from 'vue'
import { monthLabel } from '../../domain/calendar.ts'
import type { IssueKind } from '../../domain/label.ts'
import AppDialog from './AppDialog.vue'

defineProps<{ month: string; errors: number; /** 人手が足りない点 */ shortages: IssueKind[]; version: number; busy: boolean; /** 前の版から予定が変わる人。最初の公開では null */ changed: string[] | null; /** スタッフに知らせられるか */ canNotify: boolean }>()
const emit = defineEmits<{ publish: [note: string, notify: boolean]; close: [] }>()
const note = ref('')
const notify = ref(true)
</script>

<template>
  <AppDialog :title="`${monthLabel(month)}を第${version}版として公開`" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="emit('publish', note.trim(), canNotify && notify)">
      <p v-if="errors" class="rounded bg-red-50 p-2 text-sm font-bold text-red-800" role="alert">必ず守る条件の違反が{{ errors }}件あります。このまま公開しますか？</p>
      <div v-if="shortages.length" class="rounded bg-amber-50 p-2 text-sm text-amber-950" role="alert">
        <p class="font-bold">人手が足りない所があります</p>
        <ul class="flex flex-wrap gap-x-4"><li v-for="k in shortages" :key="k.label">{{ k.label }} {{ k.count }}</li></ul>
      </div>
      <p v-if="changed" class="text-sm">{{ changed.length ? `予定が変わる人（${changed.length}名）: ${changed.join('、')}` : '予定が変わる人はいません。' }}</p>
      <label class="flex flex-col gap-1 text-sm">スタッフへのひとこと（任意）
        <input v-model="note" class="input" maxlength="100" /></label>
      <label v-if="canNotify" class="flex items-center gap-2 text-sm"><input v-model="notify" type="checkbox" class="size-5" />{{ changed ? '予定が変わる人に通知する' : 'スタッフに通知する' }}</label>
      <div class="flex gap-2"><button class="btn-primary" :disabled="busy"><Send class="size-4" />公開する</button><button type="button" class="btn" @click="emit('close')">やめる</button></div>
    </form>
  </AppDialog>
</template>
