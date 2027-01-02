<script setup lang="ts">
import { useRouter } from 'vue-router'
import { beginLogin } from '../handoff.ts'
import { useCloud } from '../session.ts'

const { config } = useCloud()
const router = useRouter()
// 受け渡しのログインは、選ぶものがないのですぐに移る
const login = () => config.handoff ? beginLogin(config.handoff, '/') : router.push('/?login')
</script>

<template>
  <!-- データベースだけを決めた段階では、まだログインできない（LoginPage.vue と同じ条件） -->
  <button v-if="config.handoff || !config.database" class="btn" @click="login"><slot>ログイン</slot></button>
</template>
