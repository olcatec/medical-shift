import { monthLabel } from '../domain/calendar.ts'
import { toCsv } from '../domain/label.ts'
import type { Cell, Day } from '../domain/types.ts'
import { desktop } from './desktop.ts'
import { download } from './download.ts'
import { session } from './session.ts'
import { useTask } from './useTask.ts'

export interface ExportSource {
  month: string; days: Day[]; staff: { id: string; name: string }[]; sections: { id: string; name: string }[]; rows: Record<string, Cell[]>
}
/** シフト表の書き出し。PDFはPC版だけ */
export function useExport(source: () => ExportSource) {
  const { busy, error, run } = useTask()
  const title = () => `${session.current?.facility.name ?? ''} ${monthLabel(source().month)} シフト`.trim()
  return {
    busy, error,
    csv() {
      const s = source()
      download(`${title()}.csv`, toCsv(title(), s.days.map((d) => d.date), s.staff, s.rows, s.sections), 'text/csv')
    },
    print: () => window.print(),
    pdf: desktop ? () => run(() => desktop!.savePdf(title())) : null,
  }
}
