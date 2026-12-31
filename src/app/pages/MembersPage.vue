<script setup lang="ts">
import { Check, Copy, Plus, TriangleAlert } from '@lucide/vue'
import { computed, onUnmounted, reactive, ref, shallowRef } from 'vue'
import type { InviteDoc, JoinRequestDoc, MemberDoc, Role, StaffDoc, WithId } from '../../data/schema.ts'
import HelpTip from '../components/HelpTip.vue'
import { session, useCloud } from '../session.ts'
import { describeError, useTask } from '../useTask.ts'

const ROLES: Record<Role, string> = { admin: '施設管理者', scheduler: 'シフト作成者', staff: 'スタッフ' }
const NEW = 'new', ASK = 'ask'
const { access } = useCloud()
const { store, facility } = session.current!
const fid = session.current!.facilityId!
const { busy, error, run } = useTask()

const members = shallowRef<MemberDoc[]>()
const requests = shallowRef<JoinRequestDoc[]>([])
const invites = shallowRef<WithId<InviteDoc>[]>([])
const staff = shallowRef<WithId<StaffDoc>[]>()
const copied = ref('')
const fail = (e: Error) => { error.value = describeError(e) }
const stops = [
  access.watchMembers(fid, (v) => { members.value = v }, fail),
  access.watchJoinRequests(fid, (v) => { requests.value = v }, fail),
  access.watchInvites(fid, (v) => { invites.value = v }, fail),
  store.watch('staff', (v) => { staff.value = [...v].sort((a, b) => a.order - b.order) }, fail),
]
onUnmounted(() => { for (const stop of stops) stop() })

const linked = computed(() => new Set((members.value ?? []).map((m) => m.staffId)))
const selectable = (own: string | null) => (staff.value ?? []).filter((s) => s.id === own || (s.active && !linked.value.has(s.id)))
const url = (code: string) => `${location.origin}/join/${fid}/${code}`

// 管理者が選ぶまでは、同じ氏名のスタッフがいればそれを選んでおく。一覧の更新にも合わせる。
// メールアドレスのない申請は、だれからのものか確かめられないので、必ず管理者が選ぶ
const picked = reactive<Record<string, { role?: Role; staff?: string }>>({})
const pick = (r: JoinRequestDoc, change: { role?: Role; staff?: string }) => { picked[r.uid] = { ...picked[r.uid], ...change } }
const choice = (r: JoinRequestDoc) => {
  const { role = 'staff', staff } = picked[r.uid] ?? {}
  const free = selectable(null)
  const valid = staff !== undefined && (staff === NEW || staff === '' || free.some((s) => s.id === staff))
  return { role, staff: valid ? staff : !r.email ? ASK : free.find((s) => s.name === r.name)?.id ?? NEW }
}
const approve = (r: JoinRequestDoc) => run(async () => {
  const c = choice(r)
  let staffId: string | null = c.staff || null
  if (c.staff === NEW) {
    staffId = store.newId()
    const order = Math.max(0, ...staff.value!.map((s) => s.order)) + 1
    await store.commit([{ type: 'set', collection: 'staff', id: staffId, data: { name: r.name, order, active: true } }])
    pick(r, { staff: staffId }) // 承認だけ失敗したとき、やり直しで二重登録しないため
  }
  await access.approve(fid, r, c.role, staffId)
})
const invite = () => run(() => access.createInvite(fid, facility.name))
const copy = (code: string) => run(async () => { await navigator.clipboard.writeText(url(code)); copied.value = code })
const update = (m: MemberDoc, change: Partial<Pick<MemberDoc, 'role' | 'staffId'>>) => run(() => access.updateMember(fid, m.uid, change))
const remove = (m: MemberDoc) => {
  if (confirm(`${m.name || m.email} をこの病院から外しますか？ シフトや希望のデータは残ります。`)) void run(() => access.removeMember(fid, m.uid))
}
const value = (e: Event) => (e.target as HTMLSelectElement).value
</script>

<template>
  <p v-if="error" class="error mb-2" role="alert">{{ error }}</p>

  <section v-if="requests.length && members && staff" class="card mb-4" aria-label="参加申請">
    <h2 class="font-bold">参加申請</h2>
    <p class="flex items-center text-sm text-amber-900"><TriangleAlert class="mr-1.5 size-4 shrink-0" />本人か確かめてから承認してください<HelpTip about="本人の確認">氏名は、申請した人が自分で入力したものです。メールアドレスなどで確かめてください。</HelpTip></p>
    <div v-for="r in requests" :key="r.uid" class="flex flex-wrap items-center gap-2 py-2">
      <span class="min-w-48 flex-1">{{ r.name }}<span v-if="r.email" class="note ml-2">{{ r.email }}</span><span v-else class="ml-2 text-sm text-red-700">メールなし。本人に直接確認</span></span>
      <select class="input" aria-label="権限" :value="choice(r).role" @change="pick(r, { role: value($event) as Role })">
        <option v-for="(label, role) in ROLES" :key="role" :value="role">{{ label }}</option>
      </select>
      <select class="input" aria-label="対応するスタッフ" :value="choice(r).staff" @change="pick(r, { staff: value($event) })">
        <option v-if="choice(r).staff === ASK" :value="ASK" disabled>選んでください</option>
        <option :value="NEW">スタッフとして新しく登録</option>
        <option v-for="s in selectable(null)" :key="s.id" :value="s.id">{{ s.name }}</option>
        <option value="">シフトに入らない</option>
      </select>
      <button class="btn-primary" :disabled="busy || choice(r).staff === ASK" @click="approve(r)"><Check class="size-4" />承認</button>
      <button class="btn" :disabled="busy" @click="run(() => access.reject(fid, r.uid))">却下</button>
    </div>
  </section>

  <section class="card mb-4" aria-label="招待リンク">
    <h2 class="mb-2 font-bold">招待リンク <HelpTip about="招待">リンクを開いた人が参加を申請し、ここで承認すると参加できます。1つのリンクを全員に送れます。</HelpTip></h2>
    <div v-for="i in invites" :key="i.id" class="mb-2 flex flex-wrap items-center gap-2">
      <input class="input min-w-48 flex-1 text-sm" readonly :value="url(i.id)" aria-label="招待リンク" />
      <span class="note">{{ i.expiresAt < new Date() ? '期限切れ' : `${i.expiresAt.toLocaleDateString('ja-JP')} まで` }}</span>
      <button class="btn" @click="copy(i.id)"><component :is="copied === i.id ? Check : Copy" class="size-4" />{{ copied === i.id ? 'コピーしました' : 'コピー' }}</button>
      <button class="btn" :disabled="busy" @click="run(() => access.deleteInvite(fid, i.id))">取り消す</button>
    </div>
    <button class="btn-primary" :disabled="busy" @click="invite"><Plus class="size-4" />招待リンクを作成</button>
  </section>

  <section class="card" aria-label="メンバー">
    <h2 class="mb-2 font-bold">メンバー <HelpTip about="権限">管理者がいなくなるのを防ぐため、自分の権限は変更できません。</HelpTip></h2>
    <div v-for="m in members" :key="m.uid" class="flex flex-wrap items-center gap-2 py-2">
      <span class="min-w-48 flex-1">{{ m.name || m.email }}<span v-if="m.name" class="note ml-2">{{ m.email }}</span></span>
      <select class="input" aria-label="権限" :value="m.role" :disabled="busy || m.uid === session.user?.uid" @change="update(m, { role: value($event) as Role })">
        <option v-for="(label, role) in ROLES" :key="role" :value="role">{{ label }}</option>
      </select>
      <select class="input" aria-label="対応するスタッフ" :value="m.staffId ?? ''" :disabled="busy" @change="update(m, { staffId: value($event) || null })">
        <option value="">シフトに入らない</option>
        <option v-if="m.staffId && staff && !staff.some((s) => s.id === m.staffId)" :value="m.staffId">（スタッフが見つかりません）</option>
        <option v-for="s in selectable(m.staffId)" :key="s.id" :value="s.id">{{ s.name }}</option>
      </select>
      <button class="btn" :disabled="busy || m.uid === session.user?.uid" @click="remove(m)">外す</button>
    </div>
  </section>
</template>
