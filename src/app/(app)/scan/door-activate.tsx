"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { BanknoteIcon, CheckCircle2Icon, CreditCardIcon, QrCodeIcon, XCircleIcon } from "lucide-react"
import { SubmitButton } from "@/components/submit-button"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/client"
import type { DoorMethod } from "@/tickets/door-fields"
import type { AssignPlan } from "@/members/assign"
import { doorActivate, doorActivationFailed, doorAssign, doorCancel, doorPay, doorStatus, type DoorPay } from "./actions"
import { CashStep } from "./cash-step"
import { doorChanged } from "./door-stats"

type Option = { id: string; name: string; total: number; entry: number; fee: number; until: string | null; regular: number; interval: string; plan: AssignPlan }
type Phase = { kind: "choose" } | { kind: "cash"; orderId?: string } | { kind: "waiting"; orderId: string; qr?: string } | { kind: "done"; name: string } | { kind: "failed"; orderId?: string; error: string }

const ICONS = { cash: BanknoteIcon, qr: QrCodeIcon, terminal: CreditCardIcon }

// Door → Kontakte → "Mitgliedschaft setzen": one row per type the person at the door may assign, with what it does. A
// free one is set at once (doorAssign, asks first); one that costs something today is paid here (cash, QR, terminal) and
// the payment creates the membership (src/members/door-activate.ts). Letting in is its own step on the card.
export function DoorActivate({ eventId, contactId, name, options, methods, provider }: { eventId: string; contactId: string; name: string; options: Option[]; methods: DoorMethod[]; provider: string | null }) {
  const t = useT()
  const router = useRouter()
  const providerName = provider === "sumup" ? "SumUp" : provider === "stripe" ? "Stripe" : ""
  const methodLabel = (m: DoorMethod) => (m !== "cash" && providerName ? t.dynamic(`door.sale.via.${m}`, { provider: providerName }) : t.dynamic(`door.sale.method.${m}`))
  const money = (cents: number) => (cents ? t.money(cents) : t("door.activate.free"))
  // The type being paid for ("" = the list).
  const [typeId, setTypeId] = useState("")
  const type = options.find((o) => o.id === typeId)
  // "10,00 € Aufnahmegebühr · 10,00 € bis 31.12., danach 30,00 € pro Quartal"
  const breakdown = (o: Option) =>
    [
      o.entry > 0 && t("door.activate.entry", { price: money(o.entry) }),
      o.fee > 0 && o.until && t("door.activate.firstFee", { price: money(o.fee), date: t.date(o.until, { day: "2-digit", month: "2-digit" }), regular: money(o.regular), interval: t.dynamic(`membership.intervals.${o.interval}`) }),
    ].filter(Boolean).join(" · ")
  const day = (d: string) => t.date(d, { dateStyle: "medium" })
  const preview = (o: Option) => {
    const p = o.plan
    if (p.kind === "extend") return t("door.assign.extend", { type: o.name, date: day(p.ends_on) })
    if (p.kind !== "new") return t.dynamic(`door.assign.${p.kind}`)
    return [
      p.ends_on ? t("door.assign.new", { type: o.name, date: day(p.ends_on) }) : t("door.assign.newOpen", { type: o.name }),
      p.pauses.length > 0 && (p.pauses[0].until ? t("door.assign.pause", { date: day(p.pauses[0].until) }) : t("door.assign.pauseOpen")),
      o.total > 0 && money(o.total),
    ].filter(Boolean).join(" · ")
  }
  const [phase, setPhase] = useState<Phase>({ kind: "choose" })
  const [error, setError] = useState("")
  const [pending, start] = useTransition()

  // Paid: the membership exists now. Letting in is its own step (Einlassen on the person's panel, after printing the
  // card if wanted). If this payment created none (the person got it another way meanwhile), say so: the money has to go back.
  const letIn = async (orderId: string) => {
    if (await doorActivationFailed(orderId)) return setPhase({ kind: "failed", error: t("door.activate.failedUsed") })
    setPhase({ kind: "done", name })
    doorChanged()
    router.refresh() // the person now shows as a member with Einlassen
  }
  const handle = async (r: DoorPay) => {
    if (r.error) return r.orderId ? setPhase({ kind: "failed", orderId: r.orderId, error: r.error }) : setError(r.error)
    if (r.status === "paid") return letIn(r.orderId!)
    setPhase({ kind: "waiting", orderId: r.orderId!, qr: r.qr })
  }
  const pay = (method: DoorMethod) => {
    setError("")
    if (type) start(async () => handle(await doorActivate(eventId, contactId, type.id, method)))
  }
  // Cash (with money due) first asks what was given; only "Bar erhalten" books.
  const choose = (method: DoorMethod) => (method === "cash" && type?.total ? (setError(""), setPhase({ kind: "cash" })) : pay(method))
  const retry = (orderId: string, method: DoorMethod) => (method === "cash" ? setPhase({ kind: "cash", orderId }) : start(async () => handle(await doorPay(orderId, method))))
  const cancel = (orderId: string) => {
    waitingFor.current = null
    setPhase({ kind: "choose" })
    start(async () => void (await doorCancel(orderId)))
  }

  // Card / QR: ask every 2 s until the provider says paid or failed (answers for a cancelled order are ignored).
  const waitingFor = useRef<string | null>(null)
  useEffect(() => {
    if (phase.kind !== "waiting") return
    waitingFor.current = phase.orderId
    const id = setInterval(async () => {
      const s = await doorStatus(phase.orderId).catch(() => null)
      if (waitingFor.current !== phase.orderId) return
      if (s === "paid") {
        waitingFor.current = null
        start(() => letIn(phase.orderId))
      } else if (s && s !== "open") setPhase({ kind: "failed", orderId: phase.orderId, error: t("door.sale.notPaid") })
    }, 2000)
    return () => {
      clearInterval(id)
      waitingFor.current = null
    }
  }, [phase, t]) // eslint-disable-line react-hooks/exhaustive-deps -- letIn only reads props

  if (!options.length) return null

  if (phase.kind === "done")
    return (
      <div className="grid justify-items-center gap-3 rounded-xl border p-6 text-center">
        <CheckCircle2Icon className="size-14 text-primary" />
        <p className="text-xl font-semibold">{t("door.activate.done", { name: phase.name })}</p>
      </div>
    )

  if (phase.kind === "cash" && type)
    return (
      <CashStep
        total={type.total}
        money={money}
        pending={pending}
        error={error}
        onPaid={() => {
          const orderId = phase.orderId
          if (!orderId) return pay("cash")
          setError("")
          start(async () => handle(await doorPay(orderId, "cash")))
        }}
        onCancel={() => (phase.orderId ? cancel(phase.orderId) : setPhase({ kind: "choose" }))}
      />
    )

  if (phase.kind === "waiting" && type)
    return (
      <div className="grid justify-items-center gap-4 rounded-xl border p-6 text-center">
        <p className="text-3xl font-semibold tabular-nums">{money(type.total)}</p>
        {phase.qr ? (
          <>
            <div className="w-full max-w-xs rounded-lg bg-white p-3 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: phase.qr }} />
            <p className="text-muted-foreground">{t("door.sale.scanToPay")}</p>
          </>
        ) : (
          <>
            <CreditCardIcon className="size-16 animate-pulse text-primary" />
            <p className="text-muted-foreground">{t("door.sale.onTerminal")}</p>
          </>
        )}
        <p className="text-sm text-muted-foreground">{t("door.sale.waiting")}</p>
        <div className="grid w-full max-w-sm gap-2">
          {methods.includes("cash") && (
            <Button variant="outline" size="lg" className="h-12" disabled={pending} onClick={() => retry(phase.orderId, "cash")}>
              <BanknoteIcon /> {t("door.sale.switchCash")}
            </Button>
          )}
          <Button variant="ghost" size="lg" className="h-12" disabled={pending} onClick={() => cancel(phase.orderId)}>
            {t("door.sale.cancel")}
          </Button>
        </div>
      </div>
    )

  if (phase.kind === "failed")
    return (
      <div className="grid justify-items-center gap-4 rounded-xl border p-6 text-center">
        <XCircleIcon className="size-14 text-destructive" />
        <p className="font-medium">{phase.error}</p>
        {phase.orderId && (
          <div className="grid w-full max-w-sm gap-2">
            {methods.map((m) => {
              const Icon = ICONS[m]
              return (
                <Button key={m} size="lg" variant="outline" className="h-12" disabled={pending} onClick={() => retry(phase.orderId!, m)}>
                  <Icon /> {methodLabel(m)}
                </Button>
              )
            })}
            <Button variant="ghost" size="lg" className="h-12" disabled={pending} onClick={() => cancel(phase.orderId!)}>
              {t("door.sale.cancel")}
            </Button>
          </div>
        )}
      </div>
    )

  if (!type)
    return (
      <div className="grid gap-3 rounded-xl border p-4">
        <p className="text-sm font-medium">{t("door.assign.title")}</p>
        <ul className="grid gap-3">
          {options.map((o) => {
            const can = o.plan.kind === "new" || o.plan.kind === "extend"
            const paid = o.plan.kind === "new" && o.total > 0
            return (
              <li key={o.id} className="grid gap-2 sm:flex sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{o.name}</p>
                  <p className="text-sm text-muted-foreground">{preview(o)}</p>
                  {paid && !methods.length && <p className="text-sm text-muted-foreground">{t("door.activate.noMethods")}</p>}
                </div>
                {can &&
                  (paid ? (
                    methods.length > 0 && (
                      <Button size="lg" variant="outline" className="h-12" disabled={pending} onClick={() => setTypeId(o.id)}>
                        {t("door.activate.pay")}
                      </Button>
                    )
                  ) : (
                    <form action={doorAssign} className="grid">
                      <input type="hidden" name="event" value={eventId} />
                      <input type="hidden" name="contact" value={contactId} />
                      <input type="hidden" name="type" value={o.id} />
                      <SubmitButton size="lg" variant="outline" className="h-12" data-confirm="door.assign.confirm">
                        {t("door.assign.set")}
                      </SubmitButton>
                    </form>
                  ))}
              </li>
            )
          })}
        </ul>
      </div>
    )

  return (
    <div className="grid gap-4 rounded-xl border p-5">
      <div className="grid gap-1">
        <p className="text-xl font-semibold">{name}</p>
        <p className="text-muted-foreground">{t("door.activate.action", { type: type.name, price: money(type.total) })}</p>
        <p className="text-sm text-muted-foreground">{[preview(type), breakdown(type)].filter(Boolean).join(" · ")}</p>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="grid gap-2 sm:grid-cols-3">
        {methods.map((m) => {
          const Icon = ICONS[m]
          return (
            <Button key={m} size="lg" className="h-12" disabled={pending} onClick={() => choose(m)}>
              <Icon /> {methodLabel(m)}
            </Button>
          )
        })}
      </div>
      <Button variant="ghost" size="lg" className="h-12" disabled={pending} onClick={() => (setError(""), setTypeId(""))}>
        {t("door.sale.cancel")}
      </Button>
    </div>
  )
}
