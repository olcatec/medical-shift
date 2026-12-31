<script setup lang="ts">
import { Undo2 } from '@lucide/vue'
import { ref } from 'vue'
import { desktop, type Backup } from '../desktop.ts'
import { useTask } from '../useTask.ts'

const KIND: Record<Backup['kind'], string> = {
  daily: '毎日の自動保存', restore: '復元する前', import: '読み込む前', update: '更新する前', broken: '壊れたファイル',
}
const { busy, error, run } = useTask()
const backups = ref<Backup[]>()
void run(async () => { backups.value = await desktop!.listBackups() })
const at = (b: Backup) => new Date(b.time).toLocaleString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const restore = (b: Backup) => {
  if (!confirm(`${at(b)}の内容に戻しますか？ 今の内容もバックアップに残ります。`)) return
  void run(async () => { await desktop!.restoreBackup(b.name); location.assign('/') })
}
</script>

<template>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <p v-if="backups?.length === 0" class="note">まだありません。</p>
  <ul class="max-h-72 divide-y divide-slate-100 overflow-y-auto">
    <li v-for="b in backups" :key="b.name" class="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span class="min-w-48">{{ at(b) }}</span><span class="note flex-1">{{ KIND[b.kind] }}</span>
      <button v-if="b.kind !== 'broken'" class="btn" :disabled="busy" @click="restore(b)"><Undo2 class="size-4" />この時点に戻す</button>
    </li>
  </ul>
</template>
