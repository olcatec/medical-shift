<script setup lang="ts">
import { computed, ref } from 'vue'
import type { StaffDoc, WithId } from '../../data/schema.ts'
import { hasOnCall } from '../../domain/setup.ts'
import SkillMatrix from '../components/SkillMatrix.vue'
import StaffBulkAdd from '../components/StaffBulkAdd.vue'
import { byOrder, useData } from '../useData.ts'
import { useTask } from '../useTask.ts'

const { store, collection, document: watchDocument, loadError } = useData()
const { busy, error, run } = useTask()
const staff = collection('staff')
const skills = collection('skills')
const settings = watchDocument('settings', 'main')
const name = ref('')
const sorted = computed(() => [...(staff.value ?? [])].sort(byOrder))
const active = computed(() => sorted.value.filter((s) => s.active))

// 続けて操作しても失わないよう、順番に保存する。内容は、直前の保存が済んでから決める
let last: Promise<unknown> = Promise.resolve()
function save(make: () => WithId<StaffDoc>): Promise<boolean> {
  const job = last.then(() => run(() => {
    const { id, ...data } = make()
    return store.commit([{ type: 'set', collection: 'staff', id, data }])
  }))
  last = job
  return job
}
const change = (id: string, part: Partial<StaffDoc>) => save(() => ({ ...staff.value!.find((s) => s.id === id)!, ...part }))
async function add() {
  const added = name.value
  name.value = '' // 保存を待つ間に、次の氏名を入力できるようにする
  if (!(await save(() => ({ id: store.newId(), name: added, order: Math.max(0, ...sorted.value.map((s) => s.order)) + 1, active: true })))) name.value ||= added
}
async function rename(s: WithId<StaffDoc>, e: Event) {
  const input = e.target as HTMLInputElement
  const next = input.value.trim()
  if (!next || next === s.name || !(await change(s.id, { name: next }))) input.value = s.name
}
</script>

<template>
  <h1 class="title">スタッフ</h1>
  <p v-if="loadError || error" class="error mb-2" role="alert">{{ loadError || error }}</p>
  <p v-if="!staff || !skills || settings === undefined" class="note">読み込み中…</p>
  <template v-else>
    <section class="card mb-4">
      <h2 class="mb-2 font-bold">習熟度</h2>
      <SkillMatrix v-if="active.length && settings?.sections.length" :staff="active" :skills="skills" :sections="settings.sections" :has-night="settings.night.need > 0" :has-on-call="hasOnCall(settings)" />
      <p v-else class="note">スタッフと部門を登録すると入力できます。</p>
    </section>
    <section class="card">
      <h2 class="mb-2 font-bold">登録</h2>
      <form class="mb-3 flex gap-2" @submit.prevent="add">
        <input v-model.trim="name" class="input" placeholder="氏名" aria-label="追加するスタッフの氏名" required maxlength="100" />
        <button class="btn-primary" :disabled="busy">追加</button>
      </form>
      <details class="mb-3"><summary class="cursor-pointer text-sm">まとめて追加</summary><StaffBulkAdd :staff="staff" /></details>
      <ul class="divide-y divide-slate-100">
        <li v-for="s in sorted" :key="s.id" class="flex items-center gap-3 py-2" :class="{ 'opacity-60': !s.active }">
          <input class="input flex-1" :value="s.name" :aria-label="`${s.name}の氏名`" maxlength="100" @change="rename(s, $event)" />
          <button class="btn" :disabled="busy" @click="change(s.id, { active: !s.active })">{{ s.active ? '休止にする' : '再開する' }}</button>
        </li>
      </ul>
      <p class="note mt-3">休止にしたスタッフはシフト作成の対象から外れます。終わった月と今月のシフトは残ります。</p>
    </section>
  </template>
</template>
