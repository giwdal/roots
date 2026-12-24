// Turns a campaign/automation into an email. Pure (tested). Three formats:
// - "text": plain text; blank line = new paragraph, URLs become links
// - "rich": HTML from the editor (<RichTextEditor>); styles are inlined so email clients keep them
// - "html": the org's own pasted HTML (e.g. from Stripo/Mailchimp); kept as is, minus scripts
// {placeholders} come from the contact and (for automations) the event payload; values are HTML-escaped.
// Every mail gets a footer (with the unsubscribe link for campaigns/automations) and a plain-text version.
// A value { html, text } is a piece of our own markup (e.g. the {button} of event mails): HTML formats get it as is.
import type { T } from "../i18n/translate.ts"
import { APP_URL } from "../lib/url.ts"

export type Vars = Record<string, unknown>
export type Markup = { html: string; text: string }
export type Format = "text" | "rich" | "html"
export const FORMATS: Format[] = ["text", "rich", "html"]

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const isMarkup = (v: unknown): v is Markup => typeof v === "object" && v != null && typeof (v as Markup).html === "string"
const value = (vars: Vars, key: string) => (vars[key] == null || typeof vars[key] === "object" ? "" : String(vars[key]))

export function fill(template: string, vars: Vars, escape = false) {
  // {key}, also {{key}} (Mustache habit, as in website templates)
  return template.replace(/\{\{([a-z_]+)\}\}|\{([a-z_]+)\}/g, (_, k2: string | undefined, k1: string | undefined) => {
    const key = (k2 ?? k1)!
    const v = vars[key]
    if (isMarkup(v)) return escape ? v.html : v.text
    return escape ? esc(value(vars, key)) : value(vars, key)
  })
}

const INLINE: Record<string, string> = {
  p: "margin:0 0 14px",
  h1: "margin:0 0 12px;font-size:24px;line-height:1.3",
  h2: "margin:20px 0 10px;font-size:20px;line-height:1.3",
  h3: "margin:16px 0 8px;font-size:17px;line-height:1.3",
  a: "color:#15803d",
  ul: "margin:0 0 14px;padding-left:22px",
  ol: "margin:0 0 14px;padding-left:22px",
  blockquote: "margin:0 0 14px;padding-left:12px;border-left:3px solid #ddd;color:#555",
  img: "max-width:100%;height:auto",
  hr: "border:0;border-top:1px solid #ddd;margin:20px 0",
}
const inlineStyles = (html: string) => html.replace(/<(p|h1|h2|h3|a|ul|ol|blockquote|img|hr)(\s|>|\/)/g, (_, tag: string, rest: string) => `<${tag} style="${INLINE[tag]}"${rest}`)
const noScripts = (html: string) => html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")

export function htmlToText(html: string) {
  return html
    .replace(/<(head|style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => `${label.replace(/<[^>]+>/g, "")} (${href})`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h[1-6]|li|blockquote|div|tr)>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** Transactional mails (tickets …) have no unsubscribe link and no footer; `logo` (image URL) goes on top of editor/text mails. */
export function renderMail(t: { subject: string; body: string; format?: string }, vars: Vars, footer: { org: string; unsubscribeUrl?: string; unsubscribeLabel?: string; logo?: string | null }) {
  const subject = fill(t.subject, vars).replace(/\s+/g, " ").trim()
  const unsub = footer.unsubscribeUrl && footer.unsubscribeLabel
  // Only campaigns/automations get a footer (the unsubscribe link); event mails end where the template ends.
  const foot = unsub ? `<p style="margin:28px 0 0;font-size:12px;color:#777">${esc(footer.org)} · <a href="${esc(footer.unsubscribeUrl!)}" style="color:#777">${esc(footer.unsubscribeLabel!)}</a></p>` : ""
  const textFoot = unsub ? `\n\n--\n${footer.org} · ${footer.unsubscribeLabel}: ${footer.unsubscribeUrl}\n` : ""
  const logo = footer.logo ? `<img src="${esc(footer.logo)}" alt="${esc(footer.org)}" height="48" style="display:block;height:48px;width:auto;max-width:100%;margin:0 0 20px">` : ""
  const wrap = (inner: string) => `<div style="font:15px/1.6 system-ui,-apple-system,sans-serif;color:#1a1a1a;max-width:600px">${logo}${inner}${foot}</div>`

  if (t.format === "html") {
    const body = noScripts(fill(t.body, vars, true))
    const html = foot && /<\/body>/i.test(body) ? body.replace(/<\/body>/i, `<div style="max-width:600px;margin:0 auto;font:12px system-ui,sans-serif">${foot}</div></body>`) : body + foot
    return { subject, html, text: htmlToText(body) + textFoot }
  }
  if (t.format === "rich") {
    // Styles first, then the values: our own markup ({button}) keeps its own style attribute.
    const body = noScripts(fill(inlineStyles(t.body), vars, true))
    return { subject, html: wrap(body), text: htmlToText(body) + textFoot }
  }
  const body = fill(t.body, vars).replace(/\r\n/g, "\n").trim()
  const paragraphs = body.split(/\n{2,}/)
  const html = wrap(
    paragraphs.map((p) => `<p style="${INLINE.p}">${esc(p).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="${INLINE.a}">${u}</a>`).replace(/\n/g, "<br>")}</p>`).join(""),
  )
  return { subject, html, text: body + textFoot }
}

/** Placeholders a person gets in every email. */
export const contactVars = (c: { first_name: string | null; last_name: string | null; company: string | null; email: string | null } | null, org: string): Vars => ({
  first_name: c?.first_name ?? "",
  last_name: c?.last_name ?? "",
  name: [c?.first_name, c?.last_name].filter(Boolean).join(" ") || c?.company || "",
  email: c?.email ?? "",
  org,
})
export const BASE_PLACEHOLDERS = ["first_name", "last_name", "name", "email", "org"]

/**
 * Mails an event sends on its own (tickets, guest-list tickets, waiting-list offers) share one set of placeholders, so
 * one template fits all three: {message} says what it's about, {button} links to the tickets / the claim page.
 * {list} (guest list) and {until} (offer held until) are empty where they don't apply.
 */
export const EVENT_MAIL_KINDS = ["ticket", "guestlist", "waitlist"] as const
export type EventMailKind = (typeof EVENT_MAIL_KINDS)[number]
export const EVENT_PLACEHOLDERS = ["name", "email", "org", "event", "when", "venue", "count", "list", "until", "title", "message", "button", "link"]
export const button = (url: string, label: string): Markup => ({
  html: `<a href="${esc(url)}" style="display:inline-block;background:#15803d;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${esc(label)}</a>`,
  text: `${label}: ${url}`,
})

/** {member_no}, {member_code} and {member_qr} (the member card's QR as an image) of the person, empty without a card. */
export function memberVars(c: { member_code: string | null; memberships: { member_no: string | null; starts_on: string }[] } | null) {
  const latest = [...(c?.memberships ?? [])].sort((a, b) => b.starts_on.localeCompare(a.starts_on))[0]
  const code = c?.member_code
  return {
    member_no: latest?.member_no ?? "",
    member_code: code ?? "",
    member_qr: code
      ? { html: `<img src="${APP_URL}/api/qr/${code}" width="180" height="180" alt="${code}" style="display:block;width:180px;height:180px">`, text: code }
      : "",
  }
}

/** Placeholders that sign the person in to the member area with one click (a personal link, made when the mail is sent). */
export const PORTAL_PLACEHOLDERS = ["portal_link", "portal_button", "tickets_link", "tickets_button"]
export const wantsPortalLink = (tpl: { subject: string; body: string }) => /\{\{?(portal|tickets)_(link|button)\}/.test(tpl.subject + tpl.body)
/** `login` = the member area's login URL with the person's token; the tickets ones open the tab "Tickets". */
export function portalVars(login: string, labels: { portal: string; tickets: string }) {
  const tickets = `${login}&tab=tickets`
  return { portal_link: login, portal_button: button(login, labels.portal), tickets_link: tickets, tickets_button: button(tickets, labels.tickets) }
}

type Ev = { title: string; starts_at: string; venue_name: string | null; venue_address: string | null }

/** The placeholders of one event mail (tickets, guest list, waiting list); also the event sample of the template preview. */
export function eventMailVars(t: T, kind: EventMailKind, ev: Ev, org: string, c: { name: string; email: string; count: number; link: string; list?: string; until?: string }): Vars {
  const v = { name: c.name, event: ev.title, when: t.date(ev.starts_at, { dateStyle: "full", timeStyle: "short" }), count: c.count, list: c.list ?? "", until: c.until ?? "" }
  return {
    ...v,
    email: c.email,
    org,
    venue: [ev.venue_name, ev.venue_address].filter(Boolean).join(", "),
    title: t.dynamic(`email.eventMail.${kind}.title`, v),
    message: t.dynamic(`email.eventMail.${kind}.message`, v),
    button: button(c.link, t.dynamic(`email.eventMail.${kind}.button`)),
    link: c.link,
  }
}
