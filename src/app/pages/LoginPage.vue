<script setup lang="ts">
import {
  createUserWithEmailAndPassword, GoogleAuthProvider, sendEmailVerification, sendPasswordResetEmail,
  signInWithEmailAndPassword, signInWithPopup,
} from 'firebase/auth'
import { ref } from 'vue'
import { useCloud } from '../session.ts'
import { useTask } from '../useTask.ts'

const { auth } = useCloud()
const { busy, error, run } = useTask()
const mode = ref<'login' | 'signup' | 'reset'>('login')
const email = ref('')
const password = ref('')
const notice = ref('')

const change = (m: typeof mode.value) => { mode.value = m; notice.value = ''; error.value = '' }
const google = () => run(() => signInWithPopup(auth, new GoogleAuthProvider()))
const submit = () => run(async () => {
  if (mode.value === 'login') await signInWithEmailAndPassword(auth, email.value, password.value)
  else if (mode.value === 'signup') {
    const { user } = await createUserWithEmailAndPassword(auth, email.value, password.value)
    await sendEmailVerification(user)
  } else {
    await sendPasswordResetEmail(auth, email.value)
    notice.value = '登録されているアドレスであれば、再設定のメールが届きます'
  }
})
const TITLE = { login: 'ログイン', signup: '新規登録', reset: 'パスワードの再設定' }
</script>

<template>
  <section class="card mx-auto mt-8 max-w-sm">
    <h1 class="title">{{ TITLE[mode] }}</h1>
    <button v-if="mode !== 'reset'" class="btn mb-4 w-full" :disabled="busy" @click="google">Googleで続ける</button>
    <form class="flex flex-col gap-3" @submit.prevent="submit">
      <label class="flex flex-col text-sm">メールアドレス
        <input v-model.trim="email" class="input" type="email" autocomplete="email" required />
      </label>
      <label v-if="mode !== 'reset'" class="flex flex-col text-sm">パスワード
        <input v-model="password" class="input" type="password" required minlength="8"
          :autocomplete="mode === 'signup' ? 'new-password' : 'current-password'" />
      </label>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="notice" class="note" role="status">{{ notice }}</p>
      <button class="btn-primary" :disabled="busy">{{ mode === 'reset' ? 'メールを送る' : TITLE[mode] }}</button>
    </form>
    <div class="mt-4 flex justify-between text-sm text-teal-800 underline">
      <button v-if="mode !== 'login'" @click="change('login')">ログインへ戻る</button>
      <template v-else>
        <button @click="change('signup')">新規登録</button>
        <button @click="change('reset')">パスワードを忘れた</button>
      </template>
    </div>
  </section>
</template>
