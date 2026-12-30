import { isOff, type Issue } from './check.ts'
import type { Conflict } from './conflicts.ts'
import type { Cell, Problem } from './types.ts'

type Named = { id: string; name: string }

/** 表に入る短い名前。ほかの部門と区別できる最短の長さにする */
export function shortNames(sections: Named[]): Record<string, string> {
  return Object.fromEntries(sections.map((k) => {
    let n = 1
    while (n < k.name.length && sections.some((o) => o.id !== k.id && o.name.slice(0, n) === k.name.slice(0, n))) n++
    return [k.id, k.name.slice(0, n)]
  }))
}

/** 例: 透、透当、明、休、休*カ（* はオンコール） */
export function cellLabel(c: Cell, short: Record<string, string>): string {
  if (c.after) return '明'
  const main = (c.sectionId ? short[c.sectionId] ?? '？' : '') + (c.night ? '当' : '') || '休'
  return c.onCall ? `${main}*${short[c.onCall] ?? '？'}` : main
}

/** 本人に見せる、1日の予定。例: ['透析', '当直'] */
export function cellText(c: Cell, sections: Named[]): string[] {
  const name = (id: string) => sections.find((k) => k.id === id)?.name ?? '（削除した部門）'
  return [c.after ? '当直明け' : isOff(c) ? '休み' : c.sectionId ? name(c.sectionId) : '', c.night ? '当直' : '', c.onCall ? `待機: ${name(c.onCall)}` : ''].filter(Boolean)
}

export function toCsv(title: string, dates: string[], staff: Named[], rows: Record<string, Cell[]>, sections: Named[]): string {
  const short = shortNames(sections)
  const legend = [...sections.map((k) => `${short[k.id]}=${k.name}`), '当=当直', '明=当直明け', '休=休み', '*=オンコール'].join(' ')
  // 数式として実行されないよう、記号で始まる値には ' を付ける
  const field = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`
  const lines = [
    [title], ['氏名', ...dates.map((d) => String(Number(d.slice(8))))],
    ...staff.map((s) => [s.name, ...dates.map((_, i) => (rows[s.id]?.[i] ? cellLabel(rows[s.id]![i]!, short) : ''))]),
    [legend],
  ]
  // 先頭の BOM は、Excelで文字化けさせないため
  return `\uFEFF${lines.map((l) => l.map(field).join(',')).join('\r\n')}\r\n`
}

/** 公休の過不足は多くの人に出るため、日数ごとに1件へまとめる */
export function groupIssues(issues: Issue[]): Issue[] {
  const groups = new Map<number, Issue>()
  return issues.flatMap((i) => {
    if (i.code !== 'off-count') return [i]
    const group = groups.get(i.amount)
    if (group) { group.staffIds.push(...i.staffIds); return [] }
    const first = { ...i, staffIds: [...i.staffIds] }
    groups.set(i.amount, first)
    return [first]
  })
}

export function describeIssue(i: Issue, p: Problem): string {
  const names = i.staffIds.map((id) => p.staff.find((s) => s.id === id)?.name ?? '').join('さんと')
  const who = names && `${names}さん`
  const section = p.sections.find((k) => k.id === i.sectionId)?.name ?? '（削除した部門）'
  const text: Record<Issue['code'], () => string> = {
    'required-off': () => `${who}の「休み必須」に勤務またはオンコールが入っています`,
    'before-off': () => `${who}は翌日が休み希望ですが、当直かオンコールが入っています`,
    unskilled: () => `${who}は${section}を担当しない設定です`,
    'after-night': () => `${who}の当直明けに予定が入っています`,
    consecutive: () => `${who}の連続勤務が${p.maxConsecutive}日を超えています`,
    'night-gap': () => `${who}の当直の間隔が短すぎます`,
    'night-ineligible': () => `${who}は当直に入らない設定です`,
    'trainee-alone': () => `${section}の見習いの${who}に対して、責任者が足りません`,
    lock: () => `${who}の固定した予定と違います`,
    cell: () => p.night.includesDay ? `${who}の平日の当直に、日中の部門が入っていません` : `${who}の当直の日に、日中の勤務が入っています`,
    'section-short': () => `${section}が${i.amount}名不足しています`,
    'lead-short': () => `${section}に責任者がいません`,
    'lead-none': () => `${section}の責任者が登録されていません。「スタッフ」の画面で習熟度を設定してください`,
    'night-short': () => `当直が${i.amount}名不足しています`,
    'night-skill-short': () => `当直に${section}ができる人が${i.amount}名不足しています`,
    'oncall-short': () => `${section}のオンコールが${i.amount}名不足しています`,
    'oncall-invalid': () => `${who}は、この日の${section}のオンコールに入れません`,
    'affinity-strong': () => `${who}が同じ夜の当直です（相性: 強く避ける）`,
    'affinity-avoid': () => `${who}が同じ夜の当直です（相性: できれば避ける）`,
    'off-count': () => `${i.staffIds.length > 3 ? `${i.staffIds.length}名` : names.replaceAll('さんと', 'さん、') + 'さん'}の公休が${Math.abs(i.amount)}日${i.amount < 0 ? '少ない' : '多い'}です`,
    'off-cut-over': () => `${who}の公休が${i.amount}日少なく、上限の${p.maxOffCut}日を超えています`,
    'off-wish': () => `${who}の「できれば休み」がかないません`,
    'work-wish': () => `${who}の勤務希望がかないません`,
    'no-night': () => `${who}の「当直・オンコール免除」がかないません`,
    'section-switch': () => `${who}の担当部門が、この週に${i.amount + 1}つあります`,
  }
  return text[i.code]()
}

export function describeConflict(c: Conflict, p: Problem): string {
  const who = `${p.staff.find((s) => s.id === c.staffId)?.name ?? ''}さん`
  return `${c.day + 1}日 ${{
    'off-after-night': `${who}は当直明けになりますが、「休み必須」が入っています`,
    'off-locked': `${who}は「休み必須」ですが、勤務かオンコールが固定されています`,
    'lock-after-night': `${who}は当直明けですが、勤務が固定されています`,
    'lock-unskilled': `${who}は、固定された部門を担当しない設定です`,
    'lock-night-ineligible': `${who}は当直に入らない設定ですが、当直が固定されています`,
    'lock-night-day': p.night.includesDay ? `${who}の固定された当直に、日中の部門が入っていません` : `${who}は当直と日中の勤務が両方固定されています`,
    'lock-night-gap': `${who}の固定された当直の間隔が短すぎます`,
    'lock-oncall': `${who}の固定されたオンコールは、設定や習熟度に合いません`,
    'lock-removed': `${who}の固定された部門かオンコールは、今の設定にありません。固定を外すか、選び直してください`,
    consecutive: `${who}の固定された勤務が、連勤の上限を超えています`,
  }[c.code]}`
}
