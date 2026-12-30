<script setup lang="ts">
import { computed, ref } from 'vue'
import type { StaffDoc, WithId } from '../../data/schema.ts'
import { session } from '../session.ts'
import { useTask } from '../useTask.ts'

const props = defineProps<{ staff: WithId<StaffDoc>[] }>()
const { store } = session.current!
const { busy, error, run } = useTask()
const text = ref('')
const names = computed(() => {
  const known = new Set(props.staff.map((s) => s.name))
  return [...new Set(text.value.split(/[\n\t,、]/).map((n) => n.trim().slice(0, 100)).filter((n) => n && !known.has(n)))]
})
/** 未登録の氏名をまとめて登録する。失敗したら false */
async function save(): Promise<boolean> {
  if (names.value.length === 0) return true
  const base = Math.max(0, ...props.staff.map((s) => s.order))
  const ok = await run(() => store.commit(names.value.map((name, i) => ({
    type: 'set', collection: 'staff', id: store.newId(), data: { name, order: base + i + 1, active: true },
  }))))
  if (ok) text.value = ''
  return ok
}
defineExpose({ save })
</script>

<template>
  <label class="flex flex-col gap-1 text-sm">氏名（1行に1名。Excelの列からも貼り付けられます）
    <textarea v-model="text" class="input" rows="6" aria-label="スタッフの氏名の一覧"></textarea>
  </label>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <button v-if="names.length" type="button" class="btn mt-2" :disabled="busy" @click="save">{{ names.length }}名を登録</button>
</template>
