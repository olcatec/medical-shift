type Member = { active: boolean; order: number; id: string }

/** 名簿の順。休止中の人は後ろ */
export const byOrder = (a: Member, b: Member) =>
  Number(b.active) - Number(a.active) || a.order - b.order || a.id.localeCompare(b.id)
/** 休止していない人を、名簿の順に並べる */
export const activeOf = <T extends Member>(staff: T[] | undefined) => (staff ?? []).filter((s) => s.active).sort(byOrder)
