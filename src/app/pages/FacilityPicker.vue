<script setup lang="ts">
import { Building2, Hourglass, Link2 } from '@lucide/vue'
import { ref, watch } from 'vue'
import VerifyEmail from '../components/VerifyEmail.vue'
import { selectFacility, session, useCloud } from '../session.ts'
import { describeError, useTask } from '../useTask.ts'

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

/** 自分で病院を登録する。招待を待つスタッフが間違えて登録しないよう、押すまで入力欄を出さない */
const canSignUp = ref(false), founding = ref(false), name = ref('')
const verified = ref(!!session.user?.emailVerified)
const create = useTask()
watch(() => session.memberships?.length === 0, async (none) => { if (none) canSignUp.value = await access.canSignUp() }, { immediate: true })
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
      <section v-if="canSignUp" class="mt-2 flex flex-col gap-3 border-t border-slate-200 pt-4" aria-labelledby="found">
        <h2 id="found" class="font-bold">シフトを作る方</h2>
        <button v-if="!founding" class="btn-primary self-start" @click="founding = true"><Building2 class="size-4" />病院を登録して始める</button>
        <VerifyEmail v-else-if="!verified" reason="病院を登録する前に、メールアドレスを確認します" @verified="verified = true" />
        <form v-else class="flex flex-col gap-3" @submit.prevent="create.run(() => access.createFacility(name, session.user!))">
          <label class="flex flex-col gap-1 text-sm">病院・施設の名前<input v-model.trim="name" class="input text-base" required maxlength="100" autocomplete="organization" /></label>
          <p class="note">あなたが管理者になります。スタッフには、あとで招待リンクを送ります。</p>
          <button class="btn-primary self-start" :disabled="create.busy.value">登録する</button>
          <p v-if="create.error.value" class="error" role="alert">{{ create.error.value }}</p>
        </form>
      </section>
      <p v-else class="note">最初の管理者は、導入のときの「管理者用のリンク」から始めます</p>
    </template>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
