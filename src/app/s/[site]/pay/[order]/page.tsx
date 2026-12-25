import { notFound, redirect } from "next/navigation"
import { CircleCheckIcon } from "lucide-react"
import { Notice } from "@/components/notice"
import { SubmitButton } from "@/components/submit-button"
import { getT } from "@/i18n/server"
import { param, siteActionPath } from "@/lib/url"
import { formOfOrder, payState } from "@/payments/pay-link"
import { getSite } from "../../data"
import { payNow } from "./actions"

export const metadata = { robots: { index: false } }

// The pay page of one order (pay link, and where a payment that didn't go through lands): what is open and a button
// to pay; once paid, on to what the order was for (its form's next step), else a thank-you.
export default async function PayPage({ params, searchParams }: PageProps<"/s/[site]/pay/[order]">) {
  const { site, order } = await params
  const sp = await searchParams
  const s = await getSite(site)
  const o = s && (await payState(s.org.id, order))
  if (!s || !o) notFound()
  if (o.paid) {
    const form = await formOfOrder(s.org.id, o)
    if (form) redirect(`${siteActionPath(site, `/f/${form}`)}?done=1&o=${o.id}`)
  }
  const t = await getT()
  return (
    <main className="site-pay-page mx-auto grid max-w-xl gap-6 px-4 py-12">
      <Notice error={param(sp, "error")} />
      <header className="grid gap-1">
        <p className="text-sm text-muted-foreground">{s.org.name}</p>
        <h1 className="font-heading text-2xl font-semibold">{t(o.paid ? "payments.payLink.paidTitle" : "payments.payLink.title")}</h1>
      </header>
      {o.paid ? (
        <p className="flex items-center gap-2 rounded-lg border bg-muted px-4 py-3">
          <CircleCheckIcon className="size-5 text-primary" aria-hidden /> {t("payments.payLink.paidText")}
        </p>

      ) : (
        <>
          {o.status !== "open" && o.payable && <p className="rounded-lg border bg-muted px-4 py-3">{t("payments.payLink.failed")}</p>}
          <ul className="grid gap-1 rounded-xl border p-4 text-sm">
            {o.pay_order_items.map((i, n) => (
              <li key={n} className="flex justify-between gap-3">
                <span className="min-w-0">{i.quantity > 1 ? `${i.quantity} × ` : ""}{i.description}</span>
                <span className="tabular-nums">{t.money(i.quantity * i.unit_amount, o.currency)}</span>
              </li>
            ))}
            <li className="mt-2 flex justify-between gap-3 border-t pt-2 font-medium">
              <span>{t("payments.payLink.total")}</span>
              <span className="tabular-nums">{t.money(o.amount_total, o.currency)}</span>
            </li>
          </ul>
          {o.payable ? (
            <form action={payNow}>
              <input type="hidden" name="site" value={site} />
              <input type="hidden" name="order" value={o.id} />
              <SubmitButton className="w-full sm:w-fit">{t("payments.payLink.pay")}</SubmitButton>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">{t("payments.payLink.closed")}</p>
          )}
        </>
      )}
    </main>
  )
}
