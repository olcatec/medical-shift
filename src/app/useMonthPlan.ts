import { computed, type Ref } from 'vue'
import { buildProblem, planOf, rowsOf } from '../domain/build.ts'
import { addMonths, thisMonth } from '../domain/calendar.ts'
import { useData } from './useData.ts'

/** 1か月のシフトを作るのに要るデータと、そこから組み立てた問題と表。読み込み中の problem は null */
export function useMonthPlan(month: Ref<string>) {
  const { store, collection, document, loadError } = useData()
  const before = computed(() => addMonths(month.value, -1))
  const staff = collection('staff')
  const skills = collection('skills')
  const affinities = collection('affinities')
  const requests = collection('requests', () => ({ month: month.value }))
  const nextRequests = collection('requests', () => ({ month: addMonths(month.value, 1) }))
  const settings = document('settings', 'main')
  const period = document('periods', month)
  const draft = document('drafts', month)
  const published = document('schedules', month)
  const versions = collection('versions', () => ({ month: month.value }))
  const beforePublished = document('schedules', before)
  const beforeDraft = document('drafts', before)

  const loading = computed(() => [staff, skills, affinities, requests, nextRequests, settings, period, draft, published, versions, beforePublished, beforeDraft]
    .some((x) => x.value === undefined))
  /** 前月の表。なければ null */
  const previous = computed(() => beforePublished.value?.rows ?? beforeDraft.value?.rows ?? null)
  const problem = computed(() => loading.value || !settings.value ? null : buildProblem({
    month: month.value, staff: staff.value!, skills: skills.value!, settings: settings.value, affinities: affinities.value!,
    period: period.value!, requests: requests.value!, nextRequests: nextRequests.value!, previous: previous.value, rows: draft.value?.rows ?? {}, locks: draft.value?.locks ?? {},
    keepInactive: month.value <= thisMonth(),
  }))
  const plan = computed(() => (problem.value && draft.value ? planOf(problem.value, draft.value.rows) : null))
  const rows = computed(() => (plan.value ? rowsOf(problem.value!, plan.value) : {}))
  const requestDays = computed(() => Object.fromEntries((requests.value ?? []).map((r) => [r.staffId, r.days])))
  return { store, loadError, loading, previous, problem, plan, rows, requestDays, draft, published, versions }
}
