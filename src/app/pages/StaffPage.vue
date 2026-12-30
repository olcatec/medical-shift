<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import type { StaffDoc, WithId } from '../../data/schema.ts'
import { session } from '../session.ts'
import { describeError, useTask } from '../useTask.ts'

const { store } = session.current!
const { busy, error, run } = useTask()
const staff = shallowRef<WithId<StaffDoc>[] | null>(null)
const name = ref('')
const sorted = computed(() => [...(staff.value ?? [])].sort((a, b) =>
  Number(b.active) - Number(a.active) || a.order - b.order || a.id.localeCompare(b.id)))
onUnmounted(store.watch('staff', (v) => { staff.value = v }, (e) => { error.value = describeError(e) }))

const save = ({ id, ...data }: WithId<StaffDoc>) => run(() => store.commit([{ type: 'set', collection: 'staff', id, data }]))
async function add() {
  const order = Math.max(0, ...(staff.value ?? []).map((s) => s.order)) + 1
  const added = name.value
  name.value = '' // 保存を待つ間に、次の氏名を入力できるようにする
  if (!(await save({ id: store.newId(), name: added, order, active: true }))) name.value ||= added
}
function rename(s: WithId<StaffDoc>, e: Event) {
  const input = e.target as HTMLInputElement
  const next = input.value.trim()
  if (next && next !== s.name) void save({ ...s, name: next })
  else input.value = s.name
}
</script>

<template>
  <h1 class="title">スタッフ</h1>
  <form class="mb-4 flex gap-2" @submit.prevent="add">
    <input v-model.trim="name" class="input" placeholder="氏名" aria-label="追加するスタッフの氏名" required maxlength="100" />
    <button class="btn-primary" :disabled="busy || staff === null">追加</button>
  </form>
  <p v-if="error" class="error mb-2" role="alert">{{ error }}</p>
  <p v-if="staff === null" class="note">読み込み中…</p>
  <p v-else-if="staff.length === 0" class="note">まだ登録されていません。</p>
  <ul v-else class="card divide-y divide-slate-100 p-0">
    <li v-for="s in sorted" :key="s.id" class="flex items-center gap-3 px-3 py-2" :class="{ 'opacity-60': !s.active }">
      <input class="input flex-1" :value="s.name" :aria-label="`${s.name}の氏名`" maxlength="100" @change="rename(s, $event)" />
      <button class="btn" :disabled="busy" @click="save({ ...s, active: !s.active })">{{ s.active ? '休止にする' : '再開する' }}</button>
    </li>
  </ul>
  <p class="note mt-3">休止にしたスタッフはシフト作成の対象から外れます。過去のシフトは残ります。</p>
</template>
