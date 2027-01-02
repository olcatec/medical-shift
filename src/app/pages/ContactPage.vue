<script setup lang="ts">
import { CircleCheck, Send } from '@lucide/vue'
import { computed, reactive, ref } from 'vue'
import { CONTACT_KINDS, EMAIL, LIMITS, sendContact, type ContactForm } from '../contact.ts'
import { session, useCloud } from '../session.ts'
import { useTask } from '../useTask.ts'

const { busy, error, run } = useTask()
// ログインの確認を待たずに開くページなので、設定が届くまで待つ
const landing = computed(() => session.mode === 'cloud' && ['signed-out', 'signed-in'].includes(session.phase) ? useCloud().config.landing ?? null : undefined)
const form = reactive<ContactForm>({ kind: '導入の相談', facility: '', name: '', email: '', message: '' })
const done = ref(false)
/** 人には見えない欄。自動の投稿だけが書き込む */
const trap = ref('')
const send = () => run(async () => {
  if (!trap.value) await sendContact(form).catch((e) => { console.error(e); throw new Error('送信できませんでした。時間をおいて、もう一度お試しください') })
  done.value = true
})
</script>

<template>
  <p v-if="landing === undefined" class="note">{{ session.phase === 'failed' ? `開けませんでした: ${session.error}` : '読み込み中…' }}</p>
  <section v-else class="card mx-auto mt-4 max-w-lg sm:mt-8 sm:p-6">
    <p v-if="landing?.contact !== 'form'">ここからの問い合わせは受け付けていません。</p>
    <div v-else-if="done" class="flex flex-col items-start gap-3" role="status">
      <h1 class="flex items-center gap-2 text-xl font-bold"><CircleCheck class="size-6 text-teal-800" />送信しました</h1>
      <p>{{ form.email }} に、受け付けのお知らせを送ります。返信も同じアドレスに届きます。</p>
      <RouterLink to="/" class="btn">トップへ戻る</RouterLink>
    </div>
    <form v-else class="flex flex-col gap-4" @submit.prevent="send">
      <h1 class="text-xl font-bold">お問い合わせ</h1>
      <fieldset>
        <legend class="text-sm">種類</legend>
        <div class="mt-1 flex flex-wrap gap-2">
          <label v-for="k in CONTACT_KINDS" :key="k" class="btn has-checked:border-teal-700 has-checked:bg-teal-50 has-checked:font-bold has-focus-visible:outline-2"><input v-model="form.kind" type="radio" name="kind" :value="k" class="sr-only" />{{ k }}</label>
        </div>
      </fieldset>
      <label class="flex flex-col gap-1 text-sm"><span>施設名 <span class="text-slate-600">任意</span></span><input v-model.trim="form.facility" class="input text-base" :maxlength="LIMITS.facility" autocomplete="organization" /></label>
      <label class="flex flex-col gap-1 text-sm">お名前<input v-model.trim="form.name" class="input text-base" required :maxlength="LIMITS.name" autocomplete="name" /></label>
      <label class="flex flex-col gap-1 text-sm">メールアドレス<input v-model.trim="form.email" class="input text-base" type="email" required minlength="5" :maxlength="LIMITS.email" :pattern="EMAIL" title="例: name@example.jp" autocomplete="email" /></label>
      <label class="flex flex-col gap-1 text-sm">内容<textarea v-model.trim="form.message" class="input text-base" rows="6" required :maxlength="LIMITS.message" aria-describedby="contact-care" /></label>
      <p id="contact-care" class="note">職員の氏名や、患者の情報は書かないでください。</p>
      <div class="hidden" aria-hidden="true"><input v-model="trap" name="website" tabindex="-1" autocomplete="off" aria-label="記入しないでください" /></div>
      <p v-if="landing.privacy" class="note">送信する前に、<a :href="landing.privacy" target="_blank" rel="noreferrer" class="underline">プライバシーポリシー</a>をご確認ください。</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button class="btn-primary py-2.5" :disabled="busy"><Send class="size-4" />{{ busy ? '送信中…' : '送信する' }}</button>
    </form>
  </section>
</template>
