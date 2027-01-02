<script setup lang="ts">
import { computed } from 'vue'
import { hasOnCall } from '../../domain/setup.ts'
import { activeOf } from '../../domain/staff.ts'
import PageStatus from '../components/PageStatus.vue'
import SkillMatrix from '../components/SkillMatrix.vue'
import { useData } from '../useData.ts'

const { collection, document: watchDocument, loadError } = useData()
const staff = collection('staff')
const skills = collection('skills')
const settings = watchDocument('settings', 'main')
const active = computed(() => activeOf(staff.value))
</script>

<template>
  <PageStatus :error="loadError" :loading="!staff || !skills || settings === undefined" />
  <section v-if="staff && skills && settings !== undefined" class="card" aria-label="習熟度">
    <SkillMatrix v-if="active.length && settings?.sections.length" :staff="active" :skills="skills" :sections="settings.sections" :has-night="settings.night.need > 0" :has-on-call="hasOnCall(settings)" />
    <p v-else class="note">先に<RouterLink v-if="!active.length" to="/staff" class="text-teal-800 underline">スタッフ</RouterLink><RouterLink v-else to="/setup" class="text-teal-800 underline">部門</RouterLink>を登録してください。</p>
  </section>
</template>
