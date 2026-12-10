// Ready-made MCP prompts: guided setups Claude walks through with the person (shown as "/" commands or the "+" menu
// in Claude). Each is a checklist over existing operations; Claude asks for what's missing before it writes.
// Paths instead of operation names so the text survives renames (roots_find_operations shows both).

const ASK = `Work like a helpful setup assistant: first read what already exists, then ask the person in one short message for everything you still need (offer sensible defaults they can just accept), then create it with roots_write (batch with calls: [...]), and finish with a short summary with the app_url links. Speak the person's language (usually German). Never invent prices, dates, bank details or email addresses; ask.`

type Prompt = { name: string; title: string; description: string; args?: { name: string; description: string }[]; text: (a: Record<string, string>) => string }

export const PROMPTS: Prompt[] = [
  {
    name: "verein_einrichten",
    title: "Verein einrichten",
    description: "Sets up a club in roots step by step: own fields, membership types and fees, team invites, a membership form and a welcome email.",
    args: [{ name: "about", description: "A few words about the club (optional)" }],
    text: (a) => `Help me set up our organisation in roots${a.about ? ` (${a.about})` : ""}. ${ASK}

Checklist (skip what doesn't apply, ask before each block):
1. Overview: roots_whoami; GET /custom-fields, GET /membership-types, GET /member-settings, GET /org-members, GET /invites, GET /forms.
2. Own fields for contacts (e.g. Geburtstag, T-Shirt-Größe, Abteilung): ask which, then POST /custom-fields (entity contacts; select needs options).
3. Membership types and fees: name, amount in cents, interval, notice period → POST /membership-types. Creditor data for SEPA (name, IBAN, creditor ID) → PATCH /member-settings, only with values the person gives.
4. Team: GET /roles, ask who should get access with which role → POST /invites (roots_danger: it emails them; owner roles only in the App).
5. Membership form: POST /forms with purpose membership (fields: name, email, address, membership type, SEPA mandate, consent); tell the person the public link and that new submissions are accepted under Formulare → Einsendungen.
6. Welcome email: POST /email/templates (subject + friendly text, placeholders from GET /email/template-placeholders), then a workflow on the membership-accepted trigger with a send step with template_id (GET /workflows/catalog, validate, create inactive). Switch on only after the person read it.
7. Summary: what was created (links), what's still open (e.g. importing existing members: prompt mitglieder_importieren).`,
  },
  {
    name: "mitglieder_importieren",
    title: "Mitglieder importieren",
    description: "Imports existing members (or plain contacts) from a list or CSV the person pastes or attaches.",
    args: [{ name: "data", description: "Pasted CSV / list (optional, can also come in the chat)" }],
    text: (a) => `Import our existing members into roots. ${ASK}

1. Get the data: ${a.data ? "it is below" : "ask the person to paste the CSV / table or attach it"}. Show how you understood the columns (name, email, address, birthday, member since, membership type, IBAN …) for the first 3 rows and ask if that's right.
2. Read GET /membership-types and GET /custom-fields; map columns to them. Unknown types or fields: ask whether to create them (POST /membership-types, POST /custom-fields) or leave them out.
3. Members (with a membership) → POST /members/import; only contacts → POST /contacts/import. Import in chunks (≤ 500 rows), report rows with errors and ask how to fix them instead of guessing.
4. Bank data only from the source, never made up. Members without IBAN simply have no mandate.
5. Summary: how many imported, which rows were skipped and why, link to the members list.${a.data ? `\n\nData:\n${a.data}` : ""}`,
  },
  {
    name: "event_erstellen",
    title: "Event erstellen",
    description: "Creates an event with description, picture, tickets (types, prices, quotas), optional discount codes and publishes it when ready.",
    args: [{ name: "about", description: "What, when, where (optional)" }],
    text: (a) => `Create an event in roots${a.about ? `: ${a.about}` : ""}. ${ASK}

Ask for (with suggestions where you can): title, date + start/end time (Europe/Berlin), place (GET /locations or a venue name + address), a description (offer to write it from a few keywords and show it first), capacity, free or paid; for paid: ticket types with price, quota, sale period, max. per order, early-bird tiers, discount codes; a picture (an image URL, or the person attaches one).
Then:
1. POST /events (status draft).
2. Picture: events_image_set with image_url (https) or image_base64; if the person pasted the picture into the chat, call it without both and give them the upload link. It is shown back to you, check it fits.
3. Tickets: POST /events/{id}/ticket-types (prices in cents), tiers POST /ticket-types/{id}/tiers, codes POST /events/{id}/ticket-codes. Free events: one free type means "Anmeldung".
4. Lineup / programme if it has one: POST /events/{id}/slots, artists POST /artists.
5. Ticket mail (email module): GET /email/templates; if the person wants a special look or text for this event, read GET /email/template-placeholders, write a template (POST /email/templates, show it first) and set PATCH /events/{id} { email_template_id }. Otherwise the org's default is used.
6. Show a compact summary (date, place, tickets + prices, link) and ask whether to publish; only then PATCH /events/{id} { status: "published" }.`,
  },
  {
    name: "website_gestalten",
    title: "Website gestalten",
    description: "Designs the org's public pages: brand (colours, fonts) for all pages, header/footer, and the start page from blocks or own HTML with live placeholders – as a draft to check, then published.",
    args: [{ name: "wish", description: "What it should look like / what should be on it (optional)" }],
    text: (a) => `Design the public website of this organisation in roots${a.wish ? `: ${a.wish}` : ""}. ${ASK}

1. Read what exists: GET /site (live + draft), GET /events (upcoming, published), GET /forms; ask for the style (colours, mood, fonts – or a reference site / logo colours) and what the start page must show (next event + tickets, membership form, about text, sponsors …).
2. Brand for ALL public pages: PUT /site { theme: { mode, background, text, accent (#rrggbb), font_heading, font_body, radius } } – keep text readable on the background.
3. Header/footer if wanted: PUT /site { header_html, footer_html } (navigation, social links, sponsor logos; https images only).
4. Start page: either blocks (PUT /site { home_mode: "blocks", blocks: [...] }) or own HTML: read GET /site/template-help first, then PUT /site { home_mode: "html", home_html } with <style> and placeholders ({{#events}}…{{/events}}, {{next.url}} …) so it stays current. Use the theme variables (var(--primary) …).
5. Event pages (optional): one template for all events – PUT /site { event_html } with {{event.title}}, {{event.date}} …, and the fixed blocks {{tickets}} and {{timetable}} where they should sit (see event_placeholders / event_starter in GET /site/template-help).
6. Member area (optional): a welcome block on top of the signed-in portal – PUT /site { portal_html } with {{person.first_name}}, news, links (WhatsApp group, contact). The portal's own tabs (membership, tickets, courses …) stay as they are.
7. Everything above is a draft. Tell the person to look at the preview under Website in the App (link app_url /website/pages/start) and only on their OK publish with POST /site/publish (roots_danger: it goes live).`,
  },
  {
    name: "automation_bauen",
    title: "Automation bauen oder ändern",
    description: "Builds a new automation (workflow) or edits an existing one: reads the catalog, drafts the graph JSON, validates it, saves it inactive and switches it on only after the person agreed.",
    args: [{ name: "goal", description: "What should happen automatically (optional)" }],
    text: (a) => `Build or change an automation in roots${a.goal ? `: ${a.goal}` : ""}. ${ASK}

1. Read what exists: GET /workflows (name, active); to change one: GET /workflows/{id} (its name, description and graph are what the App exports as JSON; from an exported file send only those three, not the wrapper keys roots/version). Ask what should happen: when (trigger), under which conditions, what (email, tag, change record, notification …), with what delay.
2. GET /workflows/catalog (with trigger=<event>) for triggers, node types, objects and fields; GET /workflow-templates for ready-made graphs close to the wish – start from one when it fits.
3. Draft the graph (nodes + edges; positions optional). Texts use placeholders like {contact.first_name}.
4. POST /workflows/validate until problems is empty; fix every message instead of guessing.
5. New: POST /workflows (created inactive). Change: PATCH /workflows/{id} { graph }. Do not switch it on yet.
6. Summarise in plain words (when → if → then) with the app_url link, and say that the person can also load/export the JSON in the editor. Only after their OK: PATCH /workflows/{id} { active: true }.`,
  },
]

export const promptList = () => PROMPTS.map((p) => ({ name: p.name, title: p.title, description: p.description, arguments: (p.args ?? []).map((x) => ({ ...x, required: false })) }))

export function getPrompt(name: string, args: Record<string, string> = {}) {
  const p = PROMPTS.find((x) => x.name === name)
  if (!p) return null
  return { description: p.description, messages: [{ role: "user" as const, content: { type: "text" as const, text: p.text(args) } }] }
}
