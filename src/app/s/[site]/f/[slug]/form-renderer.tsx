"use client"

import { useActionState, useRef, useState, useSyncExternalStore } from "react"
import { DateInput } from "@/components/date-input"
import { SubmitButton } from "@/components/submit-button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { CONTACT_INPUTS, MEMBERSHIP_INPUTS, type Element } from "@/forms/elements"
import { useT } from "@/i18n/client"
import { COUNTRIES } from "@/app/(app)/contacts/fields"
import type { PublicForm } from "./data"
import { submitForm } from "./actions"
import { firstPayment } from "@/members/dues"
import { Button } from "@/components/ui/button"
import { sitePath } from "@/lib/url"

const noop = () => () => {}

// Links in the org's texts (consents, text blocks): [Satzung](https://…), [AGB](/wiki/…) (a page of this org's site) or a
// bare https:// address; everything else stays text.
function linked(text: string, site: string) {
  return text.split(/(\[[^\]\n]{1,200}\]\((?:https?:\/\/|\/)[^\s)]*\)|https?:\/\/[^\s)]*[^\s).,;:!?])/).map((part, i) => {
    const md = part.match(/^\[([^\]]+)\]\(((?:https?:\/\/|\/)[^\s)]*)\)$/)
    const url = md ? md[2] : /^https?:\/\//.test(part) ? part : null
    return url ? (
      <a key={i} href={url.startsWith("/") ? sitePath(site, url) : url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
        {md ? md[1] : part}
      </a>
    ) : (
      part
    )
  })
}

export function FormRenderer({ form, site, slug, org, link, initial = {} }: { form: PublicForm; site: string; slug: string; org: string; link?: string; initial?: Record<string, string> }) {
  const t = useT()
  const [state, action] = useActionState(submitForm, { error: "", values: initial, attempt: 0 })
  const v = (k: string) => state.values[k] ?? ""
  const regions = new Intl.DisplayNames([t.locale], { type: "region" })
  const creditor = form.creditor?.name || org
  // Steps: a "step" element starts a new one. Without JS every step shows (one long form); with JS one at a time.
  const groups = form.elements.reduce<{ title: string; els: Element[] }[]>((g, e) => (e.kind === "step" ? [...g, { title: e.title, els: [] }] : (g.at(-1)!.els.push(e), g)), [{ title: "", els: [] }]).filter((g) => g.els.length)
  const [step, setStep] = useState(0)
  // Sending stays off until every required tick box is ticked (only with JS; the browser and the server check anyway).
  const requiredTicked = () => [...(box.current?.querySelectorAll<HTMLInputElement>("input[type=checkbox][required]") ?? [])].every((c) => c.checked)
  const [ticked, setTicked] = useState(() => form.elements.every((e) => e.kind !== "consent" || !e.required || v(`consent.${e.id}`) === "on"))
  const js = useSyncExternalStore(noop, () => true, () => false) // false while server-rendered / without JS
  const box = useRef<HTMLFormElement>(null)
  // The payment step's amount follows the chosen type and start date.
  const typeEl = form.elements.find((e): e is Extract<Element, { kind: "field" }> => e.kind === "field" && e.field === "membership.type")
  const offeredTypes = form.types.filter((x) => !typeEl?.options?.length || typeEl.options.includes(x.id))
  const [picked, setPicked] = useState({ type: v("membership.type") || (offeredTypes.length === 1 ? offeredTypes[0].id : ""), starts: v("membership.starts_on") })
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
  const pickedType = form.types.find((x) => x.id === picked.type)
  const pay = pickedType ? firstPayment(pickedType, picked.starts && picked.starts > today ? picked.starts : today) : null
  const hasPayment = form.elements.some((e) => e.kind === "payment")
  const next = () => {
    const current = box.current?.querySelector<HTMLElement>(`[data-step="${step}"]`)
    const bad = [...(current?.querySelectorAll<HTMLInputElement>("input, select, textarea") ?? [])].find((el) => !el.checkValidity())
    if (bad) return bad.reportValidity()
    setStep((n) => n + 1)
    box.current?.scrollIntoView({ block: "start", behavior: "smooth" })
  }

  const field = (e: Extract<Element, { kind: "field" }>) => {
    // A form that offers exactly one type (e.g. a trial sign-up) doesn't ask: the type is given.
    if (e.field === "membership.type" && offeredTypes.length === 1) return <input key={e.id} type="hidden" name={e.field} value={offeredTypes[0].id} />
    const custom = e.field.startsWith("custom.") ? form.custom_fields.find((d) => `custom.${d.key}` === e.field) : undefined
    const builtin = CONTACT_INPUTS[e.field] ?? MEMBERSHIP_INPUTS[e.field]
    const label = e.label || custom?.label || (builtin ? t.dynamic(builtin.label) : e.field)
    const id = `f-${e.id}`
    const common = { id, name: e.field, required: e.required, defaultValue: v(e.field) }
    let input: React.ReactNode
    if (e.field === "membership.type")
      input = (
        <div role="radiogroup" aria-labelledby={`${id}-l`} className="grid gap-2">
          {form.types.filter((x) => !e.options?.length || e.options.includes(x.id)).map((x, _, offered) => (
            <label key={x.id} className="flex items-start gap-2 rounded-lg border p-3 text-sm has-checked:border-primary">
              <input type="radio" name={e.field} value={x.id} required={e.required} defaultChecked={v(e.field) === x.id || offered.length === 1} className="mt-0.5 size-4" />
              <span className="grid">
                <span className="font-medium">{x.name}</span>
                <span className="text-muted-foreground">
                  {x.interval === "none" ? t.money(x.fee_cents) : t("forms.feePer", { fee: t.money(x.fee_cents), interval: t.dynamic(`membership.intervals.${x.interval}`) })}
                  {x.entry_fee_cents > 0 && ` · ${t("forms.entryFee", { fee: t.money(x.entry_fee_cents) })}`}
                </span>
              </span>
            </label>
          ))}
        </div>
      )
    else if (custom?.type === "boolean")
      input = (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name={e.field} value="ja" defaultChecked={v(e.field) === "ja"} className="size-4" /> {label}
        </label>
      )
    else if (custom?.type === "select" || builtin?.type === "country")
      input = (
        <NativeSelect {...common} className="w-full">
          <NativeSelectOption value="">–</NativeSelectOption>
          {(custom ? custom.options.filter((o) => !e.options?.length || e.options.includes(o)) : COUNTRIES).map((o) => (
            <NativeSelectOption key={o} value={o}>
              {custom ? o : regions.of(o)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )
    else {
      const type = custom ? ({ number: "text", date: "date", email: "email", url: "url" } as Record<string, string>)[custom.type] ?? "text" : builtin?.type === "tel" ? "tel" : (builtin?.type ?? "text")
      const auto: Record<string, string> = { first_name: "given-name", last_name: "family-name", email: "email", phone: "tel", street: "street-address", postal_code: "postal-code", city: "address-level2", company: "organization", birthday: "bday" }
      input = type === "date" ? <DateInput id={common.id} name={common.name} required={common.required} defaultValue={common.defaultValue ? String(common.defaultValue) : undefined} /> : <Input {...common} type={type} autoComplete={auto[e.field] ?? "off"} maxLength={custom ? 2000 : 320} />
    }
    return (
      <div key={e.id} className="grid gap-2">
        {custom?.type !== "boolean" && (
          <Label id={`${id}-l`} htmlFor={id}>
            {label}
            {e.required && <span aria-hidden> *</span>}
          </Label>
        )}
        {input}
        {e.help && <p className="text-xs text-muted-foreground">{e.help}</p>}
      </div>
    )
  }

  const renderEl = (e: Element) =>
        e.kind === "field" ? (
          field(e)
        ) : e.kind === "text" ? (
          <p key={e.id} className="whitespace-pre-line text-sm">
            {linked(e.body, site)}
          </p>
        ) : e.kind === "consent" ? (
          <label key={e.id} className="flex items-start gap-2 text-sm">
            <input type="checkbox" name={`consent.${e.id}`} required={e.required} defaultChecked={v(`consent.${e.id}`) === "on"} className="mt-0.5 size-4" />
            <span className="whitespace-pre-line">
              {e.title && <strong className="font-medium">{e.title}: </strong>}
              {linked(e.label, site)}
              {e.required && <span aria-hidden> *</span>}
            </span>
          </label>
        ) : e.kind === "payment" && form.purpose !== "membership" ? (
          // A fixed price (online only).
          <fieldset key={e.id} className="grid gap-1 rounded-lg border p-4">
            <legend className="px-1 font-medium">{e.label}</legend>
            <p className="text-2xl font-semibold tabular-nums">{t.money(e.amount_cents ?? 0)}</p>
            <input type="hidden" name="payment" value="online" />
          </fieldset>
        ) : e.kind === "payment" ? (
          <fieldset key={e.id} className="grid gap-3 rounded-lg border p-4">
            <legend className="px-1 font-medium">{t("forms.firstAmount")}</legend>
            {pay && pay.total > 0 ? (
              <>
                <p className="text-2xl font-semibold tabular-nums">{t.money(pay.total)}</p>
                {pay.period && <p className="text-sm text-muted-foreground">{t("forms.firstAmountHint", { until: t.date(pay.period.end, { dateStyle: "medium" }) })}</p>}
                {e.cash ? (
                  <div className="grid gap-2">
                    {(["online", "cash"] as const).map((m) => (
                      <label key={m} className="flex items-center gap-2 rounded-lg border p-3 text-sm has-checked:border-primary">
                        <input type="radio" name="payment" value={m} required defaultChecked={(v("payment") || "online") === m} className="size-4" />
                        {t(m === "online" ? "forms.payOnline" : "forms.payCash")}
                      </label>
                    ))}
                  </div>
                ) : (
                  <input type="hidden" name="payment" value="online" />
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{pickedType ? t("forms.firstAmountNone") : "–"}</p>
            )}
          </fieldset>
        ) : e.kind === "mandate" ? (
          <fieldset key={e.id} className="grid gap-3 rounded-lg border p-4">
            <legend className="px-1 font-medium">{t("forms.mandate")}</legend>
            <div className="grid gap-2">
              <Label htmlFor="f-holder">{t("forms.accountHolder")}</Label>
              <Input id="f-holder" name="account_holder" maxLength={70} autoComplete="cc-name" defaultValue={v("account_holder")} />
            </div>
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
              <div className="grid gap-2">
                <Label htmlFor="f-iban">
                  IBAN<span aria-hidden> *</span>
                </Label>
                <Input id="f-iban" name="iban" required maxLength={42} autoComplete="off" defaultValue={v("iban")} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="f-bic">{t("forms.bicOptional")}</Label>
                <Input id="f-bic" name="bic" maxLength={11} autoComplete="off" defaultValue={v("bic")} />
              </div>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="mandate_ok" required defaultChecked={v("mandate_ok") === "on"} className="mt-0.5 size-4" />
              <span>{t("forms.mandateText", { creditor, id: form.creditor?.id ?? "–" })}</span>
            </label>
          </fieldset>
        ) : null
      

  return (
    <form
      ref={box}
      key={state.attempt}
      action={action}
      className="grid scroll-mt-6 gap-5"
      noValidate={false}
      onChange={(ev) => {
        const el = ev.target as unknown as HTMLInputElement
        if (el.name === "membership.type") setPicked((p) => ({ ...p, type: el.value }))
        if (el.name === "membership.starts_on") setPicked((p) => ({ ...p, starts: el.value }))
        if (el.type === "checkbox") setTicked(requiredTicked())
      }}
    >
      <input type="hidden" name="$site" value={site} />
      <input type="hidden" name="$slug" value={slug} />
      {link && <input type="hidden" name="$link" value={link} />}
      {/* Honeypot: people never see or fill it, bots usually do. */}
      <input type="text" name="$website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      {groups.map((g, i) => (
        <div key={i} data-step={i} hidden={js && i !== step} className="grid gap-5">
          {groups.length > 1 && (
            <p className="text-sm text-muted-foreground">
              {t("forms.stepOf", { n: i + 1, total: groups.length })}
              {g.title && <span className="block font-heading text-lg font-semibold text-foreground">{g.title}</span>}
            </p>
          )}
          {g.els.map(renderEl)}
        </div>
      ))}
      {state.error && (
        <p role="alert" className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {js && step > 0 && (
          <Button type="button" variant="outline" onClick={() => setStep((n) => n - 1)}>
            {t("forms.back")}
          </Button>
        )}
        {js && step < groups.length - 1 ? (
          <Button type="button" onClick={next}>
            {t("forms.next")}
          </Button>
        ) : (
          <SubmitButton disabled={js && !ticked}>{hasPayment && (pay?.total ?? 0) > 0 ? t("forms.submitPay") : t("forms.submit")}</SubmitButton>
        )}
      </div>
    </form>
  )
}
