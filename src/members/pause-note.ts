// Why a membership is paused, and what it pauses (spec §9). Pure; the pages turn the result into text.
export type PauseRow = { id: string; member_no: string | null; type: string | null; paused_from: string | null; paused_until: string | null; paused_by: string | null }

// Only a pause that has started counts (a future one shows nothing yet).
const paused = (m: PauseRow, today: string) => !!m.paused_from && m.paused_from <= today && (!m.paused_until || m.paused_until >= today)

/** `by` = the membership that paused m (automatic pause); `pauses` = memberships m pauses (m is the additional one). */
export function pauseNote(m: PauseRow, others: PauseRow[], today: string) {
  const by = paused(m, today) && m.paused_by ? others.find((o) => o.id === m.paused_by) ?? null : null
  const pauses = others.filter((o) => o.paused_by === m.id && paused(o, today))
  return { by, pauses }
}
