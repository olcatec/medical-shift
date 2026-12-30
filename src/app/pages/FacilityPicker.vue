<script setup lang="ts">
import { sendEmailVerification } from 'firebase/auth'
import { onUnmounted, ref, shallowRef, watch } from 'vue'
import type { OwnerInviteDoc, WithId } from '../../data/schema.ts'
import { selectFacility, session, useCloud } from '../session.ts'
import { describeError, useTask } from '../useTask.ts'

const { access } = useCloud()
const user = session.user!
const { busy, error, run } = useTask()
const invites = shallowRef<WithId<OwnerInviteDoc>[]>([])
const names = ref<Record<string, string>>({})
const verified = ref(user.emailVerified)
const sent = ref(false)
let stop = () => {}
onUnmounted(() => stop())

function watchInvites() {
  if (verified.value && user.email) {
    stop()
    stop = access.watchOwnerInvites(user.email, (v) => { invites.value = v }, (e) => { error.value = describeError(e) })
  }
}
watchInvites()
// 所属の一覧は、この画面を開いた後に届くことがある
watch(() => session.memberships, (list) => {
  for (const { facilityId: id } of list ?? []) {
    if (names.value[id] !== undefined) continue
    access.getFacility(id).then((f) => { names.value[id] = f?.name ?? '' }, (e) => { error.value = describeError(e) })
  }
}, { immediate: true })

const send = () => run(async () => { await sendEmailVerification(user); sent.value = true })
const recheck = () => run(async () => {
  await user.reload()
  if (!user.emailVerified) throw new Error('まだ確認できていません。メール内のリンクを開いてください')
  await user.getIdToken(true) // 権限ルールに確認済みと伝えるため、認証情報を更新する
  verified.value = true
  watchInvites()
})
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
    </template>
    <div v-for="i in invites" :key="i.id" class="rounded bg-teal-50 p-3">
      <p class="mb-2">「{{ i.facilityName }}」の管理者として招待されています。</p>
      <button class="btn-primary" :disabled="busy" @click="run(() => access.claimOwnership(i.id, user))">管理者として始める</button>
    </div>
    <div v-if="!verified && !session.memberships.length" class="border-t border-slate-200 pt-3 text-sm">
      <p class="mb-2">病院の最初の管理者になる方は、メールアドレスの確認が必要です。</p>
      <div class="flex gap-2">
        <button class="btn" :disabled="busy" @click="send">確認メールを再送</button>
        <button class="btn" :disabled="busy" @click="recheck">確認しました</button>
      </div>
      <p v-if="sent" class="note mt-2" role="status">送信しました</p>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
