<script setup lang="ts">
import { isPlanner, session } from '../session.ts'
</script>

<template>
  <h1 class="title">{{ session.current?.facility.name || 'シフト作成' }}</h1>
  <p v-if="isPlanner">まず<RouterLink to="/staff" class="text-teal-800 underline">スタッフ</RouterLink>を登録してください。シフト作成は準備中です。</p>
  <p v-else>休暇希望の入力とシフトの閲覧は準備中です。</p>
</template>
