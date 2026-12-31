<script setup lang="ts">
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
  <div class="text-sm">
    <p class="mb-2">{{ reason }} {{ session.user!.email }} に届いた確認メールのリンクを開いてから、「確認しました」を押してください。</p>
    <div class="flex gap-2">
      <button type="button" class="btn-primary" :disabled="busy" @click="recheck">確認しました</button>
      <button type="button" class="btn" :disabled="busy" @click="send">確認メールを再送</button>
    </div>
    <p v-if="sent" class="note mt-2" role="status">送信しました</p>
    <p v-if="error" class="error mt-2" role="alert">{{ error }}</p>
  </div>
</template>
