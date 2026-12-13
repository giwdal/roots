import { ChevronRightIcon } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Choice } from "@/components/choice"
import type { T } from "@/i18n/translate"
import type { Tables } from "@/lib/supabase/types"
import { INTERVALS, type Interval } from "@/members/dues"
import { PAYMENT_METHODS } from "@/members/server"
import { CustomFieldInputs } from "@/components/custom-field-inputs"
import { FormCard } from "@/components/page"
import { TitleTip } from "@/components/info-tip"
import { TypedInput } from "@/components/typed-input"
import { Textarea } from "@/components/ui/textarea"
import { formatMoney } from "@/lib/inputs"
import { type CustomValues, type FieldDef } from "@/lib/custom-fields"

export type Type = Pick<Tables<"membership_types">, "id" | "name" | "fee_cents" | "fee_is_minimum" | "interval" | "notice_months" | "active" | "entry_fee_cents">
export const TYPE_COLS = "id, name, fee_cents, fee_is_minimum, interval, notice_months, active, entry_fee_cents"
/** Types this person may give: one `can_assign_type` call per type, in one round (types are few); `keep` stays (the record's own type). */
export async function assignableTypes<T extends { id: string }>(db: { rpc: (fn: "can_assign_type", args: { p_org: string; p_type: string }) => PromiseLike<{ data: boolean | null }> }, orgId: string, types: T[], keep?: string): Promise<T[]> {
  const ok = await Promise.all(types.map((x) => (x.id === keep ? true : db.rpc("can_assign_type", { p_org: orgId, p_type: x.id }).then((r) => r.data === true))))
  return types.filter((_, i) => ok[i])
}
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })

export function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="grid max-w-xl content-start gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
    </div>
  )
}

/**
 * The membership's own fields as cards: period (type, start, end), fee, SEPA mandate, custom fields + note. Used by
 * /members/new (`optional` folds fee, mandate and note into one "optional" section) and the record's edit sheet.
 */
export function MembershipFields({ t, types, m, defs, optional }: { t: T; types: Type[]; m?: Tables<"memberships">; defs: FieldDef[]; optional?: boolean }) {
  // What applies when the own fields stay empty: the (selected) type's fee and rhythm, the payment way of the mandate.
  const type = types.find((x) => x.id === m?.type_id) ?? types.find((x) => x.active) ?? types[0]
  const ofType = (v: string) => t("membership.typeDefault", { value: v })
  const extra = (
    <>
      <FormCard id="fee" title={<TitleTip tip={t("membership.feeOwnHint")}>{t("membership.feeOwn")}</TitleTip>}>
        <div className="flex flex-wrap gap-x-8 gap-y-4">
          <div className="grid content-start gap-2">
            <Label htmlFor="m-fee">{t("membership.fee")}</Label>
            <TypedInput kind="money" id="m-fee" name="fee" placeholder={type ? (type.fee_is_minimum ? t("membership.feeFrom", { fee: t.money(type.fee_cents) }) : formatMoney(type.fee_cents)) : t("membership.feeOfType")} defaultValue={m?.fee_cents != null ? formatMoney(m.fee_cents) : ""} />
          </div>
          <DateField id="m-free" name="fee_free_until" label={t("membership.feeFreeUntil")} defaultValue={m?.fee_free_until ?? ""} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="m-interval">{t("membership.interval")}</Label>
          <Choice
            id="m-interval"
            name="fee_interval"
            label={t("membership.interval")}
            defaultValue={m?.fee_interval}
            emptyLabel={type ? ofType(t(`membership.intervals.${type.interval as Interval}`)) : t("membership.feeOfType")}
            options={INTERVALS.map((i) => ({ value: i, label: t(`membership.intervals.${i}`) }))}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="m-method">{t("membership.paymentMethod")}</Label>
          <Choice
            id="m-method"
            name="payment_method"
            label={t("membership.paymentMethod")}
            defaultValue={m?.payment_method}
            emptyLabel={t("membership.paymentAutoShort")}
            options={PAYMENT_METHODS.map((p) => ({ value: p, label: t.dynamic(`membership.paymentMethods.${p}`) }))}
          />
          <p className="text-xs text-muted-foreground">{t("membership.paymentAuto")}</p>
        </div>
      </FormCard>
      <FormCard id="mandate" title={t("membership.mandate")}>
        <MandateFields t={t} m={m} />
      </FormCard>
      <FormCard id="more" title={defs.length ? t("membership.moreFields") : t("membership.note")}>
        <CustomFieldInputs defs={defs} values={m?.custom as CustomValues | undefined} idPrefix="m-custom" />
        <div className="grid gap-2">
          {defs.length > 0 && <Label htmlFor="m-note">{t("membership.note")}</Label>}
          <Textarea id="m-note" name="note" rows={3} maxLength={5000} defaultValue={m?.note ?? ""} aria-label={t("membership.note")} className="max-w-2xl" />
        </div>
      </FormCard>
    </>
  )
  return (
    <>
      <FormCard id="membership" title={t("membership.period")}>
        <div className="grid gap-2">
          <Label htmlFor="m-type">{t("membership.type")}</Label>
          <Choice
            id="m-type"
            name="type_id"
            label={t("membership.type")}
            required
            defaultValue={m?.type_id ?? types.find((x) => x.active)?.id ?? ""}
            options={types
              .filter((x) => x.active || x.id === m?.type_id)
              .map((x) => ({ value: x.id, label: `${x.name} · ${x.fee_is_minimum ? t("membership.feeFrom", { fee: t.money(x.fee_cents) }) : t.money(x.fee_cents)} / ${t(`membership.intervals.${x.interval as Interval}`)}${!m && x.entry_fee_cents > 0 ? ` · ${t("membership.entryFeeShort", { fee: t.money(x.entry_fee_cents) })}` : ""}` }))}
          />
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-4">
          <DateField id="m-start" name="starts_on" required label={t("membership.since")} defaultValue={m?.starts_on ?? today()} />
          {m && <DateField id="m-end" name="ends_on" label={t("membership.until")} defaultValue={m.ends_on ?? ""} />}
        </div>
      </FormCard>
      {optional ? (
        // Fee, mandate and note are optional for most new members: one tap opens them (required custom fields open it).
        <details open={defs.some((d) => d.required)} className="group grid gap-6">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg border px-4 text-sm font-medium select-none hover:bg-muted [&::-webkit-details-marker]:hidden">
            <ChevronRightIcon className="size-4 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
            {t("membership.optionalSection")}
          </summary>
          <div className="mt-6 grid gap-6">{extra}</div>
        </details>
      ) : (
        extra
      )}
    </>
  )
}

/** Bank details + SEPA mandate (holder, IBAN, BIC, reference, signed on): in the full form and the `?edit=bank` dialog. */
export function MandateFields({ t, m }: { t: T; m?: Pick<Tables<"memberships">, "account_holder" | "iban" | "bic" | "mandate_ref" | "mandate_signed_on"> }) {
  return (
    <>
      <Field id="m-holder" name="account_holder" label={t("membership.accountHolder")} maxLength={70} defaultValue={m?.account_holder ?? ""} autoComplete="off" />
      <div className="flex flex-wrap gap-4">
        <div className="grid w-full max-w-md content-start gap-2">
          <Label htmlFor="m-iban">IBAN</Label>
          <TypedInput kind="iban" id="m-iban" name="iban" defaultValue={m?.iban ?? ""} />
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor="m-bic">{t("membership.bicOptional")}</Label>
          <TypedInput kind="bic" id="m-bic" name="bic" defaultValue={m?.bic ?? ""} />
        </div>
      </div>
      <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <Field id="m-ref" name="mandate_ref" label={t("membership.mandateRef")} maxLength={35} defaultValue={m?.mandate_ref ?? ""} placeholder={t("membership.mandateRefAuto")} />
        <DateField id="m-signed" name="mandate_signed_on" label={t("membership.mandateSigned")} defaultValue={m?.mandate_signed_on ?? ""} />
      </div>
    </>
  )
}

export function DateField({ id, label, ...props }: { id: string; label: string } & Omit<React.ComponentProps<"input">, "type">) {
  return (
    <div className="grid content-start gap-2">
      <Label htmlFor={id}>{label}</Label>
      <TypedInput kind="date" id={id} {...props} />
    </div>
  )
}
