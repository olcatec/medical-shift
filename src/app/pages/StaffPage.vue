<script setup lang="ts">
import { ChevronRight, Plus } from '@lucide/vue'
import { computed, ref } from 'vue'
import type { StaffDoc, WithId } from '../../data/schema.ts'
import { byOrder } from '../../domain/staff.ts'
import HelpTip from '../components/HelpTip.vue'
import NameField from '../components/NameField.vue'
import PageStatus from '../components/PageStatus.vue'
import StaffBulkAdd from '../components/StaffBulkAdd.vue'
import { useData } from '../useData.ts'
import { useTask } from '../useTask.ts'

const { store, collection, loadError } = useData()
const { busy, error, run } = useTask()
const staff = collection('staff')
const skills = collection('skills')
const name = ref('')
const sorted = computed(() => [...(staff.value ?? [])].sort(byOrder))
/** 担当できる部門がまだない人 */
const unskilled = computed(() => sorted.value.filter((s) => s.active && !Object.values(skills.value?.find((k) => k.id === s.id)?.levels ?? {}).some((n) => n > 0)))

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
</script>

<template>
  <PageStatus :error="loadError || error" :loading="!staff || !skills" />
  <template v-if="staff && skills">
    <RouterLink v-if="unskilled.length" to="/skills" class="row-link row-link-next mb-4"><span class="flex-1"><b>習熟度が未入力</b> {{ unskilled.length }}名</span><ChevronRight class="size-5 shrink-0 text-slate-400" /></RouterLink>
    <section class="card">
      <h2 class="mb-2 font-bold">名簿 <HelpTip about="休止">「休止にする」と、シフト作成の対象から外れます。終わった月と今月のシフトは残ります。</HelpTip></h2>
      <form class="mb-3 flex gap-2" @submit.prevent="add">
        <input v-model.trim="name" class="input" placeholder="氏名" aria-label="追加するスタッフの氏名" required maxlength="100" />
        <button class="btn-primary" :disabled="busy"><Plus class="size-4" />追加</button>
      </form>
      <details class="mb-3"><summary class="cursor-pointer text-sm">まとめて追加</summary><StaffBulkAdd :staff="staff" /></details>
      <ul class="divide-y divide-slate-100">
        <li v-for="s in sorted" :key="s.id" class="flex items-center gap-3 py-2" :class="{ 'opacity-60': !s.active }">
          <NameField :id="s.id" class="flex-1" :name="s.name" :save="change" />
          <button class="btn" :disabled="busy" @click="change(s.id, { active: !s.active })">{{ s.active ? '休止にする' : '再開する' }}</button>
        </li>
      </ul>
    </section>
  </template>
</template>
