<script setup lang="ts">
import { CircleCheck } from '@lucide/vue'
import { ref, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import type { OwnerInviteDoc } from '../../data/schema.ts'
import VerifyEmail from '../components/VerifyEmail.vue'
import { session, useCloud } from '../session.ts'
import { useTask } from '../useTask.ts'

/** 導入コマンドが表示したリンクから、最初の管理者を登録する */
const props = defineProps<{ facilityId: string; code: string }>()
const { access } = useCloud()
const user = session.user!
const router = useRouter()
const { busy, error, run } = useTask()
const verified = ref(user.emailVerified)
const invite = shallowRef<OwnerInviteDoc | null>()
const load = () => run(async () => { invite.value = await access.getOwnerInvite(props.facilityId) })
if (verified.value) void load()
const joined = () => session.memberships?.some((m) => m.facilityId === props.facilityId)
</script>

<template>
  <section class="card mx-auto mt-8 flex max-w-md flex-col gap-3">
    <template v-if="joined()">
      <h1 class="flex items-center gap-2 text-xl font-bold"><CircleCheck class="size-6 text-teal-800" />管理者として登録しました</h1>
      <button class="btn-primary" @click="router.push('/')">開く</button>
    </template>
    <template v-else>
      <h1 class="title">最初の管理者の登録</h1>
      <VerifyEmail v-if="!verified" reason="管理者になる前に、メールアドレスを確認します" @verified="verified = true; load()" />
      <p v-else-if="invite === undefined && !error" class="note">読み込み中…</p>
      <p v-else-if="invite === null">このリンクは使えません。{{ user.email || 'このアカウント' }} 宛てではないか、登録が済んでいます。導入のときに指定したメールアドレスでログインしてください。</p>
      <template v-else-if="invite">
        <p>「{{ invite.facilityName }}」の管理者になります。</p>
        <button class="btn-primary" :disabled="busy" @click="run(() => access.claimOwnership(facilityId, code, user))">管理者として始める</button>
      </template>
    </template>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
