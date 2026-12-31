<script setup lang="ts">
import { Building2, Hourglass, Link2 } from '@lucide/vue'
import { ref, watch } from 'vue'
import { selectFacility, session, useCloud } from '../session.ts'
import { describeError } from '../useTask.ts'

const { access } = useCloud()
const error = ref('')
const names = ref<Record<string, string>>({})
// 所属の一覧は、この画面を開いた後に届くことがある
watch(() => session.memberships, (list) => {
  for (const { facilityId: id } of list ?? []) {
    if (names.value[id] !== undefined) continue
    access.getFacility(id).then((f) => { names.value[id] = f?.name ?? '' }, (e) => { error.value = describeError(e) })
  }
}, { immediate: true })
</script>

<template>
  <p v-if="session.memberships === null" class="note">読み込み中…</p>
  <section v-else class="card mx-auto mt-8 flex max-w-md flex-col gap-3">
    <template v-if="session.memberships.length">
      <h1 class="title">病院を選択</h1>
      <button v-for="m in session.memberships" :key="m.facilityId" class="btn justify-start py-3" @click="selectFacility(m)"><Building2 class="size-5 text-teal-800" />
        {{ names[m.facilityId] ?? '…' }}
      </button>
    </template>
    <template v-else>
      <h1 class="title">まだ病院に参加していません</h1>
      <p class="flex items-start gap-2"><Link2 class="mt-0.5 size-5 shrink-0 text-teal-800" />管理者から届いた招待リンクを開いてください</p>
      <p class="flex items-start gap-2"><Hourglass class="mt-0.5 size-5 shrink-0 text-teal-800" />申請済みなら、承認されると自動で切り替わります</p>
      <p class="note">最初の管理者は、導入のときの「管理者用のリンク」から始めます</p>
    </template>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
