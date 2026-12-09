import { CheckIcon, UserIcon, UsersIcon, XIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { T } from "@/i18n/translate"
import { visitLimitReached, type MemberAtDoor } from "@/members/door"
import { DoorPanel, PanelPerson, type Tone } from "./door-panel"

/** Nothing to decide: active, not paused, nothing open, room left, visits left. The scanner lets such members in at once. */
export const memberClear = (m: MemberAtDoor) => m.result === "member" && m.state === "active" && !m.paused && !m.overdue_count && !m.full && !visitLimitReached(m)

// What the door needs to know about a member, as the door panel: green let in, amber decide (open dues, paused, limit,
// full, not a member yet), red no entry (already in, ended, unknown). Used by the scanner (client) and the person
// panel (server); `actions` = the panel's buttons, `children` = more below the facts (e.g. "Mitgliedschaft hinzufügen").
export function MemberCard({ t, m, actions, close, children }: { t: T; m: MemberAtDoor; actions?: React.ReactNode; close?: React.ReactNode; children?: React.ReactNode }) {
  const time = (at?: string | null) => (at ? t.date(at, { timeStyle: "short" }) : "")
  const ended = m.result === "member" && (m.state === "ended" || m.state === "none")
  const [tone, icon, title, subtitle]: [Tone, React.ReactNode, string, string | undefined] =
    m.result === "ok"
      ? ["ok", <CheckIcon key="i" />, t("door.screen.in"), t("door.screen.inAt", { time: time(m.checked_in_at) })]
      : m.result === "already"
        ? ["bad", <XIcon key="i" />, t("door.screen.denied"), t("door.screen.alreadyAt", { time: time(m.checked_in_at) })]
        : m.result === "invalid"
          ? ["bad", <XIcon key="i" />, t("door.member.invalid"), undefined]
          : m.result === "not_member"
            ? ["warn", <UserIcon key="i" />, t("door.member.not_member"), t("door.screen.pickType")]
            : m.result === "limit"
              ? ["warn", <UsersIcon key="i" />, t("door.member.limit"), t("door.member.limitHint")]
              : ended
                ? ["bad", <XIcon key="i" />, t("door.screen.denied"), t.dynamic(`door.member.state.${m.state === "none" ? "ended" : m.state}`)]
                : memberClear(m)
                  ? ["idle", <UserIcon key="i" />, t("door.member.member"), m.last_visit ? t("door.member.lastVisit", { date: t.date(m.last_visit, { dateStyle: "medium" }) }) : undefined]
                  : ["warn", <UserIcon key="i" />, t("door.member.member"), t("door.screen.decide")]
  return (
    <DoorPanel tone={tone} icon={icon} title={title} subtitle={subtitle} close={close} actions={actions}>
      <PanelPerson name={m.name ?? "–"} meta={[m.type, m.member_no && t("membership.numberShort", { number: m.member_no })].filter(Boolean).join(" · ") || undefined}>
        {m.state && m.state !== "none" && m.state !== "active" && <Badge variant="destructive">{t.dynamic(`door.member.state.${m.state}`)}</Badge>}
        {m.state === "active" && m.ends_on && <Badge variant="outline">{t("membership.state.ending", { date: t.date(m.ends_on) })}</Badge>}
        {m.paused && <Badge variant="destructive">{m.paused_until ? t("membership.state.pausedUntil", { date: t.date(m.paused_until) }) : t("membership.state.paused")}</Badge>}
        {!!m.overdue_count && <Badge variant="destructive">{t("door.member.overdue", { count: m.overdue_count, amount: t.money(m.overdue_cents ?? 0) })}</Badge>}
        {m.full && m.result === "member" && <Badge variant="destructive">{t("door.member.full")}</Badge>}
        {m.membership_id && (
          <Badge variant={visitLimitReached(m) ? "destructive" : "secondary"}>
            {m.visit_limit ? t("door.member.visitsOf", { count: m.visits ?? 0, limit: m.visit_limit }) : t("door.member.visits", { count: m.visits ?? 0 })}
          </Badge>
        )}
        {m.membership_id && m.event_counts === false && <Badge variant="outline">{t("door.member.notCounting")}</Badge>}
      </PanelPerson>
      {children}
    </DoorPanel>
  )
}
