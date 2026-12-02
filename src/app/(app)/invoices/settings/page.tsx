import { Choice } from "@/components/choice"
import { FormCard, Page, PageHeader } from "@/components/page"
import { SaveBar } from "@/components/save-bar"
import { TypedInput } from "@/components/typed-input"
import { notFound } from "next/navigation"
import { Notice } from "@/components/notice"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { getT } from "@/i18n/server"
import { requirePerm } from "@/lib/context"
import { param } from "@/lib/url"
import { TEMPLATES } from "@/documents/templates"
import { NumberRangeFields } from "@/components/number-range-form"
import { saveBilling } from "../actions"

// Finanzen › Einstellungen (the gear): what is printed on documents, tax, bank, then invoice and quote settings (terms, texts, number range) –
// one form, one SaveBar.

export default async function InvoiceSettings({ searchParams }: PageProps<"/invoices/settings">) {
  const ctx = await requirePerm("invoices.manage")
  if (!ctx.modules.has("invoices")) notFound()
  const t = await getT()
  const sp = await searchParams
  const [{ data: b }, { data: ranges }] = await Promise.all([
    ctx.supabase.from("org_billing").select("*").eq("org_id", ctx.org.id).maybeSingle(),
    ctx.supabase.from("number_ranges").select("kind, format, next_number, yearly_reset").eq("org_id", ctx.org.id),
  ])
  const field = (name: string, label: string, value: string | null | undefined, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="grid gap-2">
      <Label htmlFor={`b-${name}`}>{label}</Label>
      <Input id={`b-${name}`} name={name} defaultValue={value ?? ""} {...props} />
    </div>
  )
  const area = (name: string, label: string, value: string | null | undefined) => (
    <div className="grid gap-2">
      <Label htmlFor={`b-${name}`}>{label}</Label>
      <Textarea id={`b-${name}`} name={name} rows={3} defaultValue={value ?? ""} maxLength={5000} />
    </div>
  )

  return (
    <Page size="form">
      <PageHeader crumbs={[{ href: "/invoices", label: t("invoices.nav") }, { label: t("common.settings") }]} title={t("common.settings")} />
      <Notice error={param(sp, "error")} ok={param(sp, "ok")} />

      <form action={saveBilling} className="grid gap-6">
        <FormCard id="seller" title={t("invoices.seller")}>
          {field("legal_name", t("invoices.legalName"), b?.legal_name ?? ctx.org.name, { required: true, maxLength: 200 })}
          {field("street", t("contacts.street"), b?.street, { maxLength: 200 })}
          <div className="grid grid-cols-[minmax(0,7rem)_1fr] gap-4">
            <div className="grid content-start gap-2">
              <Label htmlFor="b-postal_code">{t("contacts.postalCode")}</Label>
              <TypedInput kind="postcode" id="b-postal_code" name="postal_code" defaultValue={b?.postal_code ?? ""} />
            </div>
            {field("city", t("contacts.city"), b?.city, { maxLength: 100 })}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid content-start gap-2">
              <Label htmlFor="b-email">{t("contacts.email")}</Label>
              <TypedInput kind="email" id="b-email" name="email" defaultValue={b?.email ?? ""} />
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="b-phone">{t("contacts.phone")}</Label>
              <TypedInput kind="phone" id="b-phone" name="phone" defaultValue={b?.phone ?? ""} />
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="b-website">{t("invoices.website")}</Label>
              <TypedInput kind="url" id="b-website" name="website" defaultValue={b?.website ?? ""} maxLength={200} />
            </div>
          </div>
          {field("representatives", t("invoices.representatives"), b?.representatives, { maxLength: 300, placeholder: t("invoices.representativesPlaceholder") })}
          {field("register", t("invoices.register"), b?.register, { maxLength: 200, placeholder: "Amtsgericht Köln, VR 12345" })}
        </FormCard>

        <FormCard id="tax" title={t("invoices.taxSection")}>
          <div className="grid gap-2">
            <Label htmlFor="b-tax_mode">{t("invoices.taxStatus")}</Label>
            <Choice id="b-tax_mode" name="tax_mode" label={t("invoices.taxStatus")} required defaultValue={b?.tax_mode ?? "standard"} options={(["standard", "small_business"] as const).map((x) => ({ value: x, label: t(`invoices.taxModes.${x}`) }))} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="b-ticket_vat">{t("invoices.ticketVat")}</Label>
            <Choice id="b-ticket_vat" name="ticket_vat_rate" label={t("invoices.ticketVat")} required defaultValue={String(b?.ticket_vat_rate ?? 19)} options={["19", "7", "0"].map((r) => ({ value: r, label: `${r} %` }))} />
            <p className="text-xs text-muted-foreground">{t("invoices.ticketVatHint")}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("tax_number", t("invoices.taxNumber"), b?.tax_number, { maxLength: 50, placeholder: "214/5678/1234" })}
            {field("vat_id", t("invoices.vatId"), b?.vat_id, { maxLength: 20, placeholder: "DE123456789" })}
          </div>
          <p className="text-sm text-muted-foreground">{t("invoices.taxHint")}</p>
        </FormCard>

        <FormCard id="bank" title={t("invoices.bank")} description={ctx.modules.has("shop") ? t("invoices.bankShopHint") : undefined}>
          {field("bank_name", t("invoices.bankName"), b?.bank_name, { maxLength: 100 })}
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <div className="grid content-start gap-2">
              <Label htmlFor="b-iban">{t("invoices.iban")}</Label>
              <TypedInput kind="iban" id="b-iban" name="iban" defaultValue={b?.iban ?? ""} />
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="b-bic">{t("invoices.bic")}</Label>
              <TypedInput kind="bic" id="b-bic" name="bic" defaultValue={b?.bic ?? ""} />
            </div>
          </div>
        </FormCard>

        <FormCard id="invoice" title={t("invoices.sectionInvoice")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-2">
              <Label htmlFor="b-payment_days">{t("invoices.paymentDays")}</Label>
              <TypedInput kind="number" id="b-payment_days" name="payment_days" min={0} max={365} defaultValue={String(b?.payment_days ?? 14)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="b-template">{t("invoices.template")}</Label>
              <Choice id="b-template" name="template" label={t("invoices.template")} required defaultValue={b?.template ?? "classic"} options={TEMPLATES.map((x) => ({ value: x, label: t.dynamic(`invoices.templates.${x}`) }))} />
            </div>
          </div>
          {area("invoice_intro", t("invoices.invoiceIntro"), b?.invoice_intro)}
          {area("invoice_outro", t("invoices.invoiceOutro"), b?.invoice_outro)}
          <NumberRangeFields t={t} kind="invoice" suffix="_invoice" range={ranges?.find((x) => x.kind === "invoice")} label={t("invoices.numberRange")} />
          <p className="-mt-1 text-xs text-muted-foreground">{t("invoices.numberHint")}</p>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="short_invoices" value="1" defaultChecked={b?.short_invoices ?? true} className="mt-0.5 size-4 accent-primary" />
            <span>
              {t("invoices.shortInvoices")}
              <span className="block text-xs text-muted-foreground">{t("invoices.shortInvoicesHint")}</span>
            </span>
          </label>
        </FormCard>

        <FormCard id="quote" title={t("invoices.sectionQuote")}>
          <div className="grid gap-2 sm:max-w-xs">
            <Label htmlFor="b-quote_days">{t("invoices.quoteDays")}</Label>
            <TypedInput kind="number" id="b-quote_days" name="quote_days" min={1} max={365} defaultValue={String(b?.quote_days ?? 30)} />
          </div>
          {area("quote_intro", t("invoices.quoteIntro"), b?.quote_intro)}
          {area("quote_outro", t("invoices.quoteOutro"), b?.quote_outro)}
          <NumberRangeFields t={t} kind="quote" suffix="_quote" range={ranges?.find((x) => x.kind === "quote")} label={t("invoices.numberRange")} />
          <p className="-mt-1 text-xs text-muted-foreground">{t("invoices.numberHint")}</p>
        </FormCard>
        <SaveBar />
      </form>
    </Page>
  )
}

export const instant = false
