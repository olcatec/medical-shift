<script setup lang="ts">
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
      <button v-for="m in session.memberships" :key="m.facilityId" class="btn" @click="selectFacility(m)">
        {{ names[m.facilityId] ?? '…' }}
      </button>
    </template>
    <template v-else>
      <h1 class="title">まだ病院に参加していません</h1>
      <p>管理者から届いた招待リンクを開いてください。申請済みの場合は、承認されると自動で表示されます。</p>
      <p class="note">最初の管理者になる方は、導入のときに表示された「管理者用のリンク」を開いてください。</p>
    </template>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
