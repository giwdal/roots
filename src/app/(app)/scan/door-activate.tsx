"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { BanknoteIcon, CheckCircle2Icon, CreditCardIcon, QrCodeIcon, XCircleIcon } from "lucide-react"
import { Segment, SegmentGroup } from "@/components/choice"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/client"
import type { DoorMethod } from "@/tickets/door-fields"
import { admitMember, doorActivate, doorActivationFailed, doorCancel, doorPay, doorStatus, type DoorPay } from "./actions"
import { doorChanged } from "./door-stats"

type Option = { id: string; name: string; total: number }
type Phase = { kind: "choose" } | { kind: "waiting"; orderId: string; qr?: string } | { kind: "done"; name: string } | { kind: "failed"; orderId?: string; error: string }

const ICONS = { cash: BanknoteIcon, qr: QrCodeIcon, terminal: CreditCardIcon }

// Door → Mitglieder: a contact with a membership type's door tag pays (cash, QR, terminal) and is then let in as a
// member of that type. The membership is created by the payment (src/members/door-activate.ts), the check-in here.
export function DoorActivate({ eventId, contactId, name, options, methods, provider }: { eventId: string; contactId: string; name: string; options: Option[]; methods: DoorMethod[]; provider: string | null }) {
  const t = useT()
  const router = useRouter()
  const providerName = provider === "sumup" ? "SumUp" : provider === "stripe" ? "Stripe" : ""
  const methodLabel = (m: DoorMethod) => (m !== "cash" && providerName ? t.dynamic(`door.sale.via.${m}`, { provider: providerName }) : t.dynamic(`door.sale.method.${m}`))
  const money = (cents: number) => (cents ? t.money(cents) : t("door.activate.free"))
  const [typeId, setTypeId] = useState(options[0]?.id ?? "")
  const type = options.find((o) => o.id === typeId) ?? options[0]
  const [phase, setPhase] = useState<Phase>({ kind: "choose" })
  const [error, setError] = useState("")
  const [pending, start] = useTransition()

  // Paid: the membership exists now → let in. If this payment created none (the person got it another way meanwhile),
  // say so: the money has to go back.
  const letIn = async (orderId: string) => {
    if (await doorActivationFailed(orderId)) return setPhase({ kind: "failed", error: t("door.activate.failedUsed", { type: type.name }) })
    const m = await admitMember(eventId, contactId)
    if (m.result === "ok" || m.result === "already") {
      setPhase({ kind: "done", name })
      doorChanged()
      // Reload with a toast (like the other door actions): the person now shows as a member on this page.
      const sp = new URLSearchParams(window.location.search)
      sp.set("ok", t("door.activate.done", { name }))
      router.replace(`?${sp}`, { scroll: false })
    } else setPhase({ kind: "failed", error: m.result === "error" ? m.message : t("door.activate.failedUsed", { type: type.name }) })
  }
  const handle = async (r: DoorPay) => {
    if (r.error) return r.orderId ? setPhase({ kind: "failed", orderId: r.orderId, error: r.error }) : setError(r.error)
    if (r.status === "paid") return letIn(r.orderId!)
    setPhase({ kind: "waiting", orderId: r.orderId!, qr: r.qr })
  }
  const pay = (method: DoorMethod) => {
    setError("")
    start(async () => handle(await doorActivate(eventId, contactId, type.id, method)))
  }
  const retry = (orderId: string, method: DoorMethod) => start(async () => handle(await doorPay(orderId, method)))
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

  if (!type) return null

  if (phase.kind === "done")
    return (
      <div className="grid justify-items-center gap-3 rounded-xl border p-6 text-center">
        <CheckCircle2Icon className="size-14 text-primary" />
        <p className="text-xl font-semibold">{t("door.activate.done", { name: phase.name })}</p>
      </div>
    )

  if (phase.kind === "waiting")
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

  return (
    <div className="grid gap-4 rounded-xl border p-5">
      <div className="grid gap-1">
        <p className="text-xl font-semibold">{name}</p>
        <p className="text-muted-foreground">{t("door.activate.action", { type: type.name, price: money(type.total) })}</p>
      </div>
      {options.length > 1 && (
        <SegmentGroup label={t("door.activate.pick")}>
          {options.map((o) => (
            <Segment key={o.id} name="door-activate-type" value={o.id} label={`${o.name} · ${money(o.total)}`} defaultChecked={o.id === typeId} onPick={setTypeId} />
          ))}
        </SegmentGroup>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="grid gap-2 sm:grid-cols-3">
        {/* Free: one button; collect() marks a 0 € order paid with any method. */}
        {(type.total ? methods : methods.slice(0, 1)).map((m) => {
          const Icon = ICONS[m]
          return (
            <Button key={m} size="lg" className="h-12" disabled={pending} onClick={() => pay(m)}>
              <Icon /> {type.total ? methodLabel(m) : t("door.activate.pay")}
            </Button>
          )
        })}
      </div>
    </div>
  )
}
