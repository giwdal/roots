import { CheckIcon, UserIcon, UsersIcon, XIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { DetailList } from "@/components/detail-list"
import type { T } from "@/i18n/translate"
import { visitLimitReached, type MemberAtDoor } from "@/members/door"
import { DoorPanel, PanelPerson, type Tone } from "./door-panel"

/** Nothing to decide: active, not paused, nothing open, room left, visits left. The scanner lets such members in at once. */
export const memberClear = (m: MemberAtDoor) => (m.entry === false ? m.result === "member" && !!m.ticket_code : m.result === "member" && m.state === "active" && !m.paused && !m.overdue_count && !m.full && !visitLimitReached(m))

// What the door needs to know about a member, as the door panel: green let in, amber decide (open dues, paused, limit,
// full, not a member yet), red no entry (already in, ended, unknown). Used by the scanner (client) and the person
// panel (server); `actions` = the panel's buttons, `children` = more below the facts (e.g. "Mitgliedschaft hinzufügen").
export function MemberCard({ t, m, actions, close, children }: { t: T; m: MemberAtDoor; actions?: React.ReactNode; close?: React.ReactNode; children?: React.ReactNode }) {
  const time = (at?: string | null) => (at ? t.date(at, { timeStyle: "short" }) : "")
  const ended = m.result === "member" && m.entry !== false && (m.state === "ended" || m.state === "none")
  const status: [Tone, React.ReactNode, string, string | undefined] | null =
    m.result === "ok"
      ? ["ok", <CheckIcon key="i" />, t("door.screen.in"), t("door.screen.inAt", { time: time(m.checked_in_at) })]
      : m.result === "already"
        ? ["bad", <XIcon key="i" />, t("door.screen.denied"), t("door.screen.alreadyAt", { time: time(m.checked_in_at) })]
        : m.result === "invalid"
          ? ["bad", <XIcon key="i" />, t("door.member.invalid"), undefined]
          : m.result === "not_member"
            ? ["warn", <UserIcon key="i" />, t("door.member.not_member"), t("door.screen.pickType")]
            : m.result === "no_ticket"
              ? ["bad", <XIcon key="i" />, t("door.member.no_ticket"), t("door.member.no_ticketHint")]
              : m.result === "limit"
              ? ["warn", <UsersIcon key="i" />, t("door.member.limit"), t("door.member.limitHint")]
              : ended
                ? ["bad", <XIcon key="i" />, t("door.screen.denied"), t.dynamic(`door.member.state.${m.state === "none" ? "ended" : m.state}`)]
                : null
  // A running membership: the person is the headline (name, then type · number), no extra "Mitglied" title.
  const meta = [m.membership_id && t("door.member.member"), m.type, m.member_no && t("membership.numberShort", { number: m.member_no })].filter(Boolean).join(" · ") || undefined
  const named = !status
  const [tn, icn, ttl, sub] = status ?? []
  // What needs attention (badges), then the facts as label · value rows.
  const warnings = [
    m.state && m.state !== "none" && m.state !== "active" && <Badge key="state" variant="destructive">{t.dynamic(`door.member.state.${m.state}`)}</Badge>,
    m.state === "active" && m.ends_on && <Badge key="ends" variant="outline">{t("membership.state.ending", { date: t.date(m.ends_on) })}</Badge>,
    m.paused && <Badge key="paused" variant="destructive">{m.paused_until ? t("membership.state.pausedUntil", { date: t.date(m.paused_until) }) : t("membership.state.paused")}</Badge>,
    !!m.overdue_count && <Badge key="dues" variant="destructive">{t("door.member.overdue", { count: m.overdue_count, amount: t.money(m.overdue_cents ?? 0) })}</Badge>,
    m.full && m.result === "member" && <Badge key="full" variant="destructive">{t("door.member.full")}</Badge>,
    m.membership_id && m.result !== "limit" && visitLimitReached(m) && <Badge key="limit" variant="destructive">{t("door.member.limit")}</Badge>,
  ].filter(Boolean)
  const facts: [string, string][] = [
    ...(m.checked_in_at ? [[t("door.member.factIn"), time(m.checked_in_at)] as [string, string]] : []),
    ...(m.membership_id
      ? [[t("door.member.factVisits"), [m.visit_limit ? t("door.member.visitOf", { count: m.visits ?? 0, limit: m.visit_limit }) : t("door.member.visits", { count: m.visits ?? 0 }), m.event_counts === false && t("door.member.notCounting")].filter(Boolean).join(" · ")] as [string, string]]
      : []),
    ...(m.last_visit && m.result === "member" ? [[t("door.member.factLast"), t.date(m.last_visit, { dateStyle: "medium" })] as [string, string]] : []),
  ]
  return (
    <DoorPanel
      tone={named ? (memberClear(m) ? "idle" : "warn") : tn!}
      icon={named ? <UserIcon /> : icn}
      title={named ? (m.name ?? "–") : ttl!}
      subtitle={named ? [meta, !memberClear(m) && t("door.screen.decide")].filter(Boolean).join(" · ") : sub}
      close={close}
      actions={actions}
    >
      {!named && <PanelPerson name={m.name ?? "–"} meta={meta} />}
      {warnings.length > 0 && <div className="flex flex-wrap gap-1.5">{warnings}</div>}
      {facts.length > 0 && <DetailList className="rounded-xl border p-4" items={facts.map(([label, value]) => ({ label, value }))} />}
      {children}
    </DoorPanel>
  )
}
