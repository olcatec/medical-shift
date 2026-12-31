<script setup lang="ts">
import { CircleCheck, Hourglass } from '@lucide/vue'
import { onUnmounted, ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import type { InviteDoc } from '../../data/schema.ts'
import VerifyEmail from '../components/VerifyEmail.vue'
import { session, useCloud } from '../session.ts'
import { describeError, useTask } from '../useTask.ts'

const props = defineProps<{ facilityId: string; code: string }>()
const { access } = useCloud()
const user = session.user!
const router = useRouter()
const { busy, error, run } = useTask()
const invite = shallowRef<InviteDoc | null>()
const pending = ref(false)
const verified = ref(!user.email || user.emailVerified)
const name = ref(user.displayName ?? '')

void run(async () => { invite.value = await access.getInvite(props.facilityId, props.code) })
onUnmounted(access.watchMyJoinRequest(props.facilityId, user.uid,
  (v) => { pending.value = v }, (e) => { error.value = describeError(e) }))
const joined = () => session.memberships?.some((m) => m.facilityId === props.facilityId)
const submit = () => run(() => access.requestToJoin(props.facilityId, props.code, user, name.value))
</script>

<template>
  <section class="card mx-auto mt-8 flex max-w-md flex-col gap-3">
    <template v-if="joined()">
      <h1 class="flex items-center gap-2 text-xl font-bold"><CircleCheck class="size-6 text-teal-800" />参加しました</h1>
      <button class="btn-primary" @click="router.push('/')">開く</button>
    </template>
    <template v-else-if="pending">
      <h1 class="flex items-center gap-2 text-xl font-bold"><Hourglass class="size-6 text-teal-800" />申請しました</h1>
      <p>管理者が承認すると、この画面が切り替わります。</p>
    </template>
    <p v-else-if="invite === undefined && !error" class="note">読み込み中…</p>
    <p v-else-if="invite && invite.expiresAt < new Date()">招待リンクの期限が切れています。管理者に新しいリンクを頼んでください。</p>
    <p v-else-if="invite === null">招待リンクが正しくないか、取り消されています。</p>
    <template v-else-if="invite && !verified">
      <h1 class="title">「{{ invite.facilityName }}」に参加</h1>
      <VerifyEmail reason="参加を申請する前に、メールアドレスを確認します" @verified="verified = true" />
    </template>
    <form v-else-if="invite" class="flex flex-col gap-3" @submit.prevent="submit">
      <h1 class="title">「{{ invite.facilityName }}」に参加</h1>
      <label class="flex flex-col text-sm">氏名
        <input v-model.trim="name" class="input" required maxlength="100" autocomplete="name" />
      </label>
      <button class="btn-primary" :disabled="busy">参加を申請</button>
    </form>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
