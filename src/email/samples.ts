// Example data for the template preview and its test mail (pure, so the editor renders it in the browser): one set per
// place a template is sent from, with the placeholders that place fills.
import { CONFIRM_PLACEHOLDERS } from "../forms/confirm.ts"
import type { T } from "../i18n/translate.ts"
import { SHOP_PLACEHOLDERS } from "../shop/fields.ts"
import { BASE_PLACEHOLDERS, button, contactVars, EVENT_PLACEHOLDERS, eventMailVars, renderMail, type Vars } from "./render.ts"

export const SAMPLE_CONTEXTS = ["member", "form", "shop", "event"] as const
export type SampleContext = (typeof SAMPLE_CONTEXTS)[number]
export const sampleContext = (v: unknown): SampleContext => SAMPLE_CONTEXTS.find((c) => c === v) ?? "event"

export const SAMPLE_PLACEHOLDERS: Record<SampleContext, readonly string[]> = {
  member: [...BASE_PLACEHOLDERS, "member_no"],
  form: CONFIRM_PLACEHOLDERS,
  shop: SHOP_PLACEHOLDERS,
  event: EVENT_PLACEHOLDERS,
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Text as our own markup (like {answers} / {details} when sent): blank line = new paragraph. */
const md = (text: string) => ({ html: text.split("\n\n").map((p) => `<p>${esc(p)}</p>`).join(""), text })

/** SAMPLES[context] for one org and reader (`email` = the person looking, `link` = the org's public address). */
export function samples(t: T, org: string, email: string, link: string): Record<SampleContext, Vars> {
  const person = contactVars({ first_name: t("email.samples.firstName"), last_name: t("email.samples.lastName"), company: null, email }, org)
  const name = String(person.name)
  const number = "1001"
  const total = t.money(4500)
  const item = t("email.samples.item")
  const intro = t("store.mail.confirmation.message", { number, org })
  return {
    member: { ...person, member_no: "1042" },
    form: {
      ...person,
      form: t("email.samples.formName"),
      answers: md(t("email.samples.answers", { name, email })),
      confirm_button: button(link, t("forms.confirmButton")),
      confirm_link: link,
    },
    shop: {
      name,
      email,
      org,
      number,
      total,
      amount: total,
      title: t("store.mail.confirmation.title", { number, org }),
      message: md(`${intro}\n\n1× ${item} · ${total}`),
      details: md(`1× ${item} · ${total}`),
      button: button(link, t("store.mail.button")),
      link,
    },
    // Next year's 20 June, 19:00: a fixed date, so server and browser render the same text.
    event: eventMailVars(t, "ticket", { title: t("email.eventMail.sampleEvent"), starts_at: `${new Date().getFullYear() + 1}-06-20T17:00:00Z`, venue_name: t("email.eventMail.sampleVenue"), venue_address: null }, org, { name, email, count: 2, link }),
  }
}

/** The template as that place would send it: workflow mails without logo, the others with the org's logo on top. */
export const renderSample = (context: SampleContext, tpl: { subject: string; body: string; format: string }, vars: Vars, org: { name: string; logo?: string | null }) =>
  renderMail(tpl, vars, context === "member" ? { org: org.name } : { org: org.name, logo: org.logo })
