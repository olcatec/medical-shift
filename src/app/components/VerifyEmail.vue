<script setup lang="ts">
import { Check, Mail } from '@lucide/vue'
import { sendEmailVerification } from 'firebase/auth'
import { ref } from 'vue'
import { session } from '../session.ts'
import { useTask } from '../useTask.ts'

/** メールアドレスが本人のものかを確かめてもらう。確認できるまで、参加の申請や管理者の登録はできない */
defineProps<{ reason: string }>()
const emit = defineEmits<{ verified: [] }>()
const { busy, error, run } = useTask()
const sent = ref(false)
const send = () => run(async () => { await sendEmailVerification(session.user!); sent.value = true })
const recheck = () => run(async () => {
  const user = session.user!
  await user.reload()
  if (!user.emailVerified) throw new Error('まだ確認できていません。メール内のリンクを開いてください')
  await user.getIdToken(true) // 権限ルールに確認済みと伝えるため、認証情報を更新する
  emit('verified')
})
</script>

<template>
  <div class="flex flex-col gap-3 text-sm">
    <p>{{ reason }}</p>
    <ol class="steps">
      <li><span class="min-w-0 break-words"><b>{{ session.user!.email }}</b> に届いたメールのリンクを開く</span></li>
      <li><div class="flex flex-wrap gap-2">
        <button type="button" class="btn-primary" :disabled="busy" @click="recheck"><Check class="size-4" />確認しました</button>
        <button type="button" class="btn" :disabled="busy" @click="send"><Mail class="size-4" />確認メールを再送</button></div></li>
    </ol>
    <p v-if="sent" class="note" role="status">送信しました</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </div>
</template>
