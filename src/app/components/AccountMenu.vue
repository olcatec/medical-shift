<script setup lang="ts">
import { ArrowLeftRight, LogOut } from '@lucide/vue'
import { leaveFacility, logOut, session } from '../session.ts'
</script>

<template>
  <div v-if="session.user" class="p-2">
    <p class="break-all px-2 py-1.5"><span class="font-bold">{{ session.current?.facility.name }}</span><br /><span class="text-slate-600">{{ session.user.displayName || session.user.email }}</span></p>
    <button v-if="(session.memberships?.length ?? 0) > 1" type="button" class="menu-item" @click="leaveFacility"><ArrowLeftRight class="size-4.5" />病院を切り替え</button>
    <button type="button" class="menu-item" @click="logOut"><LogOut class="size-4.5" />ログアウト</button>
  </div>
</template>
