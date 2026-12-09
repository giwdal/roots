"use client"

import { useState } from "react"
import { BanknoteIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { TypedInput } from "@/components/typed-input"
import { useT } from "@/i18n/client"
import { formatMoney, moneyCents } from "@/lib/inputs"

// Cash at the door (sale and membership activation): the amount, what was given, the change; only "Bar erhalten" books.
export function CashStep({ total, money, pending, error, onPaid, onCancel }: { total: number; money: (cents: number) => string; pending: boolean; error?: string; onPaid: () => void; onCancel: () => void }) {
  const t = useT()
  const [given, setGiven] = useState("")
  const g = moneyCents(given)
  const back = g !== null ? g - total : null
  const quick = [...new Set([total, ...[500, 1000, 2000, 5000, 10000].map((n) => Math.ceil(total / n) * n)])].filter((n) => n >= total).slice(0, 4)
  return (
    <div className="grid gap-4 rounded-xl border p-5">
      <p className="text-center text-3xl font-semibold tabular-nums">{money(total)}</p>
      <div className="grid gap-2">
        <Label htmlFor="door-given">{t("door.sale.given")}</Label>
        <div className="grid grid-cols-4 gap-2">
          {quick.map((n) => (
            <Button key={n} variant="outline" className="h-12 tabular-nums" onClick={() => setGiven(formatMoney(n))}>
              {money(n)}
            </Button>
          ))}
        </div>
        <TypedInput kind="money" id="door-given" value={given} onChange={(e) => setGiven(e.target.value)} className="h-12 text-lg" />
      </div>
      {back !== null && back >= 0 && <p className="text-center text-xl">{t("door.sale.change", { amount: money(back) })}</p>}
      {error && <p className="text-center text-sm text-destructive">{error}</p>}
      <Button size="lg" className="h-14 text-base" disabled={pending} onClick={onPaid}>
        <BanknoteIcon /> {pending ? t("door.sale.booking") : t("door.sale.cashReceived")}
      </Button>
      <Button variant="ghost" disabled={pending} onClick={onCancel}>
        {t("common.cancel")}
      </Button>
    </div>
  )
}
