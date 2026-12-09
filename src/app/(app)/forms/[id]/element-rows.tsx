"use client"

import { useRef, useState } from "react"
import { ArrowDownIcon, ArrowUpIcon, PlusCircleIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import type { Element } from "@/forms/elements"
import { useT } from "@/i18n/client"

type Row = Element & { key: string }

/**
 * The form's elements as inline rows inside the builder's one form (saved with its SaveBar as the JSON `elements`):
 * edit in place, ↑ ↓ to reorder, ✕ removes (asks first), "+ Element hinzufügen" lists the fields not used yet, text,
 * consent and (membership forms, once) the SEPA mandate. `fields` = every field the form may use with its label.
 */
export function ElementRows({ initial, fields, membership, disabled }: { initial: Element[]; fields: { value: string; label: string; choices?: { value: string; label: string }[] }[]; membership: boolean; disabled?: boolean }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const next = useRef(0)
  const [rows, setRows] = useState<Row[]>(() => initial.map((e) => ({ ...e, key: e.id })))
  // The SaveBar listens for change events inside the form: adding, moving or removing a row is a change too.
  const changed = () => requestAnimationFrame(() => box.current?.dispatchEvent(new Event("change", { bubbles: true })))
  const set = (rows: Row[], notify = true) => {
    setRows(rows)
    if (notify) changed()
  }
  const patch = (key: string, p: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? ({ ...x, ...p } as Row) : x)))
  const move = (i: number, d: -1 | 1) => {
    const r = [...rows]
    ;[r[i], r[i + d]] = [r[i + d], r[i]]
    set(r)
  }
  const add = (e: Element) => set([...rows, { ...e, key: `new:${next.current++}` } as Row])
  const label = (f: string) => fields.find((x) => x.value === f)?.label ?? f
  const unused = fields.filter((f) => !rows.some((r) => r.kind === "field" && r.field === f.value))
  const json = JSON.stringify(rows.map(({ key, ...e }) => (key.startsWith("new:") ? { ...e, id: undefined } : e)))

  return (
    <div ref={box} className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <input type="hidden" name="elements" value={json} />
      <ol className="grid grid-cols-[minmax(0,1fr)] gap-2">
        {rows.map((e, i) => (
          <li key={e.key} className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t.dynamic(`forms.kinds.${e.kind}`)}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">
                {e.kind === "field" ? label(e.field) : e.kind === "consent" ? e.title || e.label : e.kind === "text" ? e.body.slice(0, 80) : e.kind === "step" ? e.title : e.kind === "payment" ? t("forms.kinds.payment") : t("forms.mandate")}
              </span>
              {!disabled && (
                <div className="flex shrink-0 gap-1">
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={t("forms.moveUp")} title={t("forms.moveUp")} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUpIcon />
                  </Button>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={t("forms.moveDown")} title={t("forms.moveDown")} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDownIcon />
                  </Button>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={t("forms.remove")} title={t("forms.remove")} data-confirm="forms.confirmRemoveElement" onClick={() => set(rows.filter((x) => x.key !== e.key))}>
                    <XIcon />
                  </Button>
                </div>
              )}
            </div>
            {e.kind === "field" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor={`l-${e.key}`}>{t("forms.label")}</Label>
                  <Input id={`l-${e.key}`} value={e.label ?? ""} onChange={(v) => patch(e.key, { label: v.target.value })} maxLength={200} placeholder={label(e.field)} disabled={disabled} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`h-${e.key}`}>{t("forms.help")}</Label>
                  <Input id={`h-${e.key}`} value={e.help ?? ""} onChange={(v) => patch(e.key, { help: v.target.value })} maxLength={500} disabled={disabled} />
                </div>
              </div>
            )}
            {e.kind === "field" && fields.find((f) => f.value === e.field)?.choices?.length ? (
              <fieldset className="grid gap-1.5">
                <legend className="mb-1 text-sm font-medium">{t("forms.offered")}</legend>
                {fields
                  .find((f) => f.value === e.field)!
                  .choices!.map((c) => (
                    <label key={c.value} className="flex min-h-7 w-fit items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={!e.options?.length || e.options.includes(c.value)}
                        onChange={(v) => {
                          const all = fields.find((f) => f.value === e.field)!.choices!.map((x) => x.value)
                          const now = new Set(e.options?.length ? e.options : all)
                          if (v.target.checked) now.add(c.value)
                          else now.delete(c.value)
                          patch(e.key, { options: now.size === all.length ? undefined : all.filter((x) => now.has(x)) })
                        }}
                        disabled={disabled}
                        className="size-4 accent-primary"
                      />
                      {c.label}
                    </label>
                  ))}
                <p className="text-xs text-muted-foreground">{t("forms.offeredHint")}</p>
              </fieldset>
            ) : null}
            {e.kind === "consent" && (
              <div className="grid gap-2">
                <Label htmlFor={`cq-${e.key}`}>{t("forms.consentTitle")}</Label>
                <Input id={`cq-${e.key}`} value={e.title ?? ""} onChange={(v) => patch(e.key, { title: v.target.value || undefined })} maxLength={200} disabled={disabled} className="max-w-xs" />
                <Label htmlFor={`c-${e.key}`}>{t("forms.consentText")}</Label>
                <Textarea id={`c-${e.key}`} rows={2} value={e.label} onChange={(v) => patch(e.key, { label: v.target.value })} maxLength={1000} disabled={disabled} />
                <p className="text-xs text-muted-foreground">{t("forms.linksHint")}</p>
                <Label htmlFor={`ct-${e.key}`}>{t("forms.consentTag")}</Label>
                <Input id={`ct-${e.key}`} value={e.tag ?? ""} onChange={(v) => patch(e.key, { tag: v.target.value })} maxLength={40} placeholder={t("forms.consentTagPlaceholder")} disabled={disabled} className="max-w-xs" />
              </div>
            )}
            {e.kind === "text" && (
              <div className="grid gap-2">
                <Label htmlFor={`b-${e.key}`}>{t("forms.textBody")}</Label>
                <Textarea id={`b-${e.key}`} rows={3} value={e.body} onChange={(v) => patch(e.key, { body: v.target.value })} maxLength={5000} disabled={disabled} />
                <p className="text-xs text-muted-foreground">{t("forms.linksHint")}</p>
              </div>
            )}
            {e.kind === "mandate" && <p className="text-xs text-muted-foreground">{t("forms.mandateHint")}</p>}
            {e.kind === "step" && (
              <div className="grid gap-2">
                <Label htmlFor={`s-${e.key}`}>{t("forms.stepTitle")}</Label>
                <Input id={`s-${e.key}`} value={e.title} onChange={(v) => patch(e.key, { title: v.target.value })} maxLength={200} disabled={disabled} />
                <p className="text-xs text-muted-foreground">{t("forms.stepHint")}</p>
              </div>
            )}
            {e.kind === "payment" && (
              <div className="grid gap-2">
                {membership && <p className="text-xs text-muted-foreground">{t("forms.paymentHint")}</p>}
                {membership ? (
                  <label className="flex min-h-8 w-fit items-center gap-2 text-sm">
                    <input type="checkbox" checked={e.cash} onChange={(v) => patch(e.key, { cash: v.target.checked })} disabled={disabled} className="size-4 accent-primary" /> {t("forms.paymentCash")}
                  </label>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
                    <div className="grid gap-1">
                      <Label htmlFor={`pl-${e.key}`}>{t("forms.priceLabel")}</Label>
                      <Input id={`pl-${e.key}`} value={e.label ?? ""} maxLength={140} required onChange={(v) => patch(e.key, { label: v.target.value })} disabled={disabled} placeholder={t("forms.priceLabelPlaceholder")} />
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor={`pa-${e.key}`}>{t("forms.price")}</Label>
                      <Input id={`pa-${e.key}`} type="number" inputMode="decimal" min="0.5" step="0.01" required value={e.amount_cents ? e.amount_cents / 100 : ""} onChange={(v) => patch(e.key, { amount_cents: Math.round(Number(v.target.value) * 100) || undefined })} disabled={disabled} className="tabular-nums" />
                    </div>
                  </div>
                )}
                <div className="grid gap-1">
                  <Label htmlFor={`from-${e.key}`}>{t(membership ? "forms.memberFrom" : "forms.createFrom")}</Label>
                  <NativeSelect id={`from-${e.key}`} value={e.from ?? ""} onChange={(v) => patch(e.key, { from: (v.target.value || undefined) as "submit" | "payment" | undefined })} disabled={disabled} className="w-full max-w-xs">
                    <NativeSelectOption value="">{t(membership ? "forms.memberFromAuto" : "forms.createFromAuto")}</NativeSelectOption>
                    <NativeSelectOption value="submit">{t("forms.memberFromSubmit")}</NativeSelectOption>
                    <NativeSelectOption value="payment">{t("forms.memberFromPayment")}</NativeSelectOption>
                  </NativeSelect>
                  <p className="text-xs text-muted-foreground">{t(membership ? "forms.memberFromHint" : "forms.createFromHint")}</p>
                </div>
              </div>
            )}
            {(e.kind === "field" || e.kind === "consent") && (
              <label className="flex min-h-8 w-fit items-center gap-2 text-sm">
                <input type="checkbox" checked={e.required} onChange={(v) => patch(e.key, { required: v.target.checked })} disabled={disabled} className="size-4 accent-primary" /> {t("forms.required")}
              </label>
            )}
          </li>
        ))}
      </ol>
      {!disabled && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="inline-flex min-h-8 w-fit items-center gap-1.5 text-sm text-[var(--link)] hover:underline" />}>
            <PlusCircleIcon className="size-4" /> {t("forms.addElement")}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" title={t("forms.addElement")} className="max-h-80 min-w-56 overflow-y-auto">
            {unused.length > 0 && (
              <>
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{t("forms.kinds.field")}</DropdownMenuLabel>
                  {unused.map((f) => (
                    <DropdownMenuItem key={f.value} onClick={() => add({ id: "", kind: "field", field: f.value, required: false })}>
                      {f.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={() => add({ id: "", kind: "text", body: "" })}>{t("forms.kinds.text")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => add({ id: "", kind: "consent", label: t("forms.consent"), required: true })}>{t("forms.kinds.consent")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => add({ id: "", kind: "step", title: "" })}>{t("forms.kinds.step")}</DropdownMenuItem>
            {membership && !rows.some((r) => r.kind === "mandate") && <DropdownMenuItem onClick={() => add({ id: "", kind: "mandate" })}>{t("forms.mandate")}</DropdownMenuItem>}
            {!rows.some((r) => r.kind === "payment") && <DropdownMenuItem onClick={() => add({ id: "", kind: "payment", cash: membership })}>{t("forms.kinds.payment")}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
