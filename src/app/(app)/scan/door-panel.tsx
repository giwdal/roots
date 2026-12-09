import { cn } from "@/lib/utils"

export type Tone = "idle" | "ok" | "warn" | "bad"

const FRAME: Record<Tone, string> = {
  idle: "border-border bg-card",
  ok: "border-[var(--success)] bg-[var(--success)]/10",
  warn: "border-[var(--warning)] bg-[var(--warning)]/10",
  bad: "border-destructive bg-destructive/10",
}
const DOT: Record<Tone, string> = {
  idle: "bg-muted text-foreground",
  ok: "bg-[var(--success)] text-white",
  warn: "bg-[var(--warning)] text-black",
  bad: "bg-destructive text-white",
}
const TITLE: Record<Tone, string> = { idle: "", ok: "text-[var(--success)]", warn: "text-[var(--warning)]", bad: "text-destructive" }

// The door's right-hand panel (server and client): one state at a time, readable from a step away. Colour = what to do:
// green let in, amber decide/collect, red no entry. Head (icon, big title, one line), the person, facts, actions at
// the bottom (thumb reach). No hooks, so the scanner (client) and the page (server) share it.
export function DoorPanel({ tone = "idle", icon, title, subtitle, eyebrow, close, children, actions }: { tone?: Tone; icon?: React.ReactNode; title: string; subtitle?: string; eyebrow?: string; close?: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section role="status" aria-live="assertive" className={cn("grid min-h-full content-start gap-4 rounded-2xl border-2 p-4 md:min-h-[32rem] md:gap-5 md:grid-rows-[auto_1fr_auto] md:p-7", FRAME[tone])}>
      <div className="flex items-center gap-4">
        {icon && <span className={cn("grid size-11 shrink-0 place-items-center rounded-full md:size-16 [&_svg]:size-6 md:[&_svg]:size-7", DOT[tone])}>{icon}</span>}
        <div className="grid min-w-0 flex-1 gap-0.5">
          {eyebrow && <p className="text-sm text-muted-foreground">{eyebrow}</p>}
          <h2 className={cn("text-2xl font-semibold tracking-tight break-words md:text-4xl", TITLE[tone])}>{title}</h2>
          {subtitle && <p className="text-sm text-muted-foreground md:text-base">{subtitle}</p>}
        </div>
        {close}
      </div>
      <div className="grid content-start gap-4">{children}</div>
      {/* Phones: stacked, the main (last) action at the bottom, closest to the thumb. */}
      {actions && <div className="flex flex-col gap-2 sm:flex-row sm:items-center [&>*]:min-h-14">{actions}</div>}
    </section>
  )
}

/** The person inside a panel: big name, one muted line, chips. */
export function PanelPerson({ name, meta, children }: { name?: string; meta?: string; children?: React.ReactNode }) {
  // Without a name (the panel's title already is the person): just the badges.
  if (!name) return children ? <div className="flex flex-wrap gap-1.5">{children}</div> : null
  return (
    <div className="grid gap-2 rounded-xl bg-background/60 p-4">
      <p className="text-xl font-semibold break-words md:text-3xl">{name}</p>
      {meta && <p className="text-muted-foreground">{meta}</p>}
      {children && <div className="flex flex-wrap gap-1.5">{children}</div>}
    </div>
  )
}
