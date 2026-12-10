# Mail-Vorlagen an einem Ort – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Alle Mails einer Org werden unter Kommunikation › E-Mail-Vorlagen gepflegt. Automationen, Formulare und Shop wählen eine Vorlage. Die alten E-Mail-Automationen und die eigenen Shop-Texte werden automatisch in Vorlagen umgezogen, ohne dass eine Mail verloren geht oder doppelt kommt.

**Architecture:** Die vorhandene Tabelle `email_templates` wird die eine Vorlagen-Tabelle (Option A: eine Vorlage = eine fertige Mail mit Name, Betreff, Format, Inhalt). Workflow-Schritt, Formular und Shop speichern nur eine `template_id`. Der Umzug läuft als idempotenter Schritt im stündlichen Worker (`migrateMails()`), damit er erst nach dem Deploy des neuen Codes läuft. Jede einzelne E-Mail-Automation wird in einer SQL-Funktion atomar umgestellt (Workflow anlegen, alte Automation aus, wartende Mails umbiegen).

**Tech Stack:** Next.js 16, Supabase (Postgres, RLS), zod, `node --test`, vorhandene Bausteine `renderMail()`, `renderEventMail()`, `<DataTable>`, `<SaveBar>`, `<SegmentGroup>`, `<PaperPreview>`.

**Spec:** Es gibt kein eigenes Design-Dokument. Die Entscheidungen stehen unten unter „Entscheidungen“. Das UI zeigt der Canvas „Mail-Vorlagen in roots – UI-Entwurf“, Seite „Entwurf 2: Ein Ort für Mails“ (https://claude.ai/artifact/QQxf1PQDHGbFQJDhj6qRwN), Artboards A–E.

## Entscheidungen

1. Eine Vorlage = eine fertige Mail: Name, Betreff, Format (`rich` | `html` | `text`), Inhalt. Kein gemeinsamer Rahmen. HTML darf `<style>` enthalten (`renderMail` inlined die Styles schon).
2. Nav „Kommunikation“: **Kampagnen** (bisher „E-Mails“, Pfad `/email` bleibt), **E-Mail-Vorlagen** (`/email/templates`, neu), **Formulare**, **Versand** (`/email/log`). Der Reiter E-Mail › Automationen entfällt. `/email/automations` leitet auf `/email/templates` um.
3. Vorlagen-Seite `/email/templates/<id>`: links Name, Betreff, Format, Editor, Platzhalter-Chips. Rechts Live-Vorschau mit „Beispieldaten“ (Mitgliedschaft · Formular · Shop · Event), „Desktop | Handy“ und „Test senden“ (Betreff mit `[Test] `). Darunter „Verwendet in“ mit Links. Telefon: Tabs „Bearbeiten | Vorschau“.
4. Liste `/email/templates`: Spalte „Verwendet in“. Grünes Badge „Aktiv in N Automation(en)“, wenn ein aktiver Workflow die Vorlage sendet. Filter `?use=used|unused`.
5. Workflow-Schritt „E-Mail senden“: `Vorlage | Schneller Text`. Schneller Text = heutiger Rich-Text.
6. Formular: Bestätigungs-Mail (Double Opt-in) `Vorlage | Schnelle Antwort`. Die Vorlage muss `{confirm_button}` oder `{confirm_link}` enthalten. Die Danke-Mail ohne Double Opt-in kann optional eine Vorlage nutzen, sonst bleibt der heutige feste Text.
7. Shop › Einstellungen › Käufer-Mails: pro Anlass An/Aus + Vorlage (oder „roots-Standard“). Kein eigenes Textfeld mehr.
8. Kampagnen: „Neue Kampagne“ kann mit einer Vorlage starten (`/email/new?template=<id>`). Betreff und Inhalt werden kopiert und gehören dann der Kampagne.
9. Löschen einer Vorlage ist gesperrt, solange sie verwendet wird.
10. Brevo-Vorlagen und Brevo-Events sind **nicht** Teil dieses Plans (eigene Aufgabe danach).
11. Die Tabelle `email_automations` bleibt nach dem Umzug stehen (Historie in `email_sends` hängt mit `on delete cascade` daran). Abbau später in einer eigenen Aufgabe.

## Global Constraints

- Eigener Branch `feat/mail-templates` aus `origin/main` in eigenem Worktree. Nichts aus anderen Sessions anfassen.
- Keine KI-Zuschreibung in Commits (AGENTS.md).
- Schema nur über neue Dateien `supabase/migrations/<yyyymmddhhmmss>_<name>.sql` + `npm run db:push`, danach `npm run db:types`, `npm run db:test`, MCP `get_advisors`.
- Kein Test in der Org Coppi. Manuelle Tests in Domes.
- Alle UI-Texte in `src/i18n/messages/de.json` und `en.json`.
- Jede Änderung, die die App kann, kann auch die Key-API (`src/api/v1/`), mit klarer `summary`/`description`.
- Referenzierte `template_id` immer gegen die Org prüfen (`eq("org_id", orgId)`).
- UI nach `docs/design/app.md`: `<SaveBar>`, `<SegmentGroup>`, `<DataTable>`, kein eigenes Widget, Vorschau nur im sandboxed iframe.
- `npm test`, `npm run lint`, `npm run build` grün vor jedem Commit (nicht `build`, während `next dev` läuft).

## Review Focus

1. **Verzögerte Mails, die beim Umzug schon in `email_sends` warten** (Automation mit Verzögerung): Sie gehen genau einmal raus, mit dem alten Inhalt. Heute würde der Queue-Worker sie still auf `skipped` setzen, sobald die Automation `active = false` ist. → Task 1 biegt sie in derselben Transaktion auf den Workflow um, Task 6 prüft es in Domes.
2. **Ereignis ohne Kontakt** (`form.submitted` eines Mitgliedsantrags vor der Annahme: nur `payload.email`): Die alte Automation schickte an diese Adresse. Der Workflow-Schritt warf bisher „no person for this run“. → Task 3 `recipient()` mit Test.
3. **Vorlage wird gelöscht, während sie verwendet wird** (App, API, Race): Löschen ist gesperrt. Fehlt sie beim Senden trotzdem, scheitert der Versand sichtbar (`failed`, „Template not found“), der Shop fällt auf roots-Standard zurück. → Tests in Task 2 und Task 5.
4. **Formular-Vorlage ohne Bestätigungslink**: Speichern wird abgelehnt, sonst kann niemand bestätigen. → Test in Task 4.
5. **Umzug läuft zweimal oder bricht mitten ab** (stündlicher Worker, Timeout): keine doppelten Workflows oder Vorlagen. → Sperre + `workflow_id`-Prüfung in der SQL-Funktion (Task 1), Test der reinen Planung in Task 6.

Bekannter Unterschied, kein Fehler: Ereignisse, die ein Workflow selbst auslöst (Header `x-roots-workflow`), starten keine Workflows. Die alte E-Mail-Automation feuerte auch darauf. Der Umzugsbericht (Task 6) nennt jede umgezogene Automation, damit das bei Bedarf geprüft werden kann. Coppi hat keine E-Mail-Automationen.

---

### Task 1: Datenbank – Umzugsfunktionen

**Files:**
- Create: `supabase/migrations/20261210120000_mail_templates.sql`
- Modify: `supabase/tests/isolation.sql`
- Modify: `src/lib/supabase/types.ts` (generiert)

**Interfaces:**
- Produces:
  - Spalte `email_automations.workflow_id uuid references public.workflows on delete set null` (gesetzt = umgezogen)
  - `public.migrate_email_automation(p_automation uuid, p_template jsonb, p_graph jsonb, p_node text) returns uuid` (nur `service_role`)
  - `public.migrate_shop_mails(p_org uuid, p_templates jsonb, p_mails jsonb) returns int` (nur `service_role`)

- [ ] **Step 1: Migration schreiben**
  - `migrate_email_automation`: `security definer`, `search_path = ''`. Sperrt die Zeile (`for update`). Ist `workflow_id` schon gesetzt → gibt sie zurück, sonst nichts tun. Ist das Modul `automations` der Org aus → `return null` (Automation bleibt alt und läuft weiter).
  - Sonst in einer Transaktion: `insert into email_templates (id, org_id, name, subject, body, format)` aus `p_template` (`id` kommt aus TS). `insert into workflows (org_id, name, trigger_type, graph, active)` mit `name = automation.name`, `trigger_type = automation.event_type`, `active = automation.active`. `update email_automations set active = false, workflow_id = <neu>`. `update email_sends set automation_id = null, workflow_id = <neu>, workflow_node = p_node where automation_id = p_automation and status in ('queued', 'sending')`.
  - `migrate_shop_mails`: sperrt die Zeile in `shop_settings` der Org (`for update`), fügt jede Vorlage aus `p_templates` (Array mit `id, name, subject, body, format`) ein und schreibt `p_mails` nach `shop_settings.mails`. Gibt die Anzahl neuer Vorlagen zurück. Schon umgezogen (kein `message` mehr in `shop_settings.mails`) → `0`, nichts ändern.
  - Für beide: `revoke execute … from public, anon, authenticated; grant execute … to service_role`.
- [ ] **Step 2: Isolation-Test ergänzen** – in `supabase/tests/isolation.sql`: ein `authenticated`-Mitglied darf `migrate_email_automation` und `migrate_shop_mails` nicht ausführen (erwartet: `permission denied`).
- [ ] **Step 3: Anwenden und prüfen**
  Run: `npm run db:push && npm run db:types && npm run db:test`
  Expected: `isolation: all checks passed`. MCP `get_advisors` (security + performance): keine neuen Hinweise.
- [ ] **Step 4: Commit** – `git commit -m "Mail templates: migration functions for email automations and shop texts"`

### Task 2: Versand – Vorlage im Workflow-Schritt und in der Queue

**Files:**
- Modify: `src/email/render.ts` (`memberVars` hierher, exportieren)
- Create: `src/email/source.ts`, Test `src/email/source.test.mjs`
- Modify: `src/email/server.ts:63-120` (`processEmailQueue`)
- Modify: `src/automations/graph.ts:67` (`NODE_DATA.send_email`), `:167` (`filled`)
- Test: `src/automations/graph.test.mjs`

**Interfaces:**
- Produces:
  - `memberVars(c)` aus `src/email/render.ts` (gleiche Signatur wie heute in `server.ts:156`)
  - `NODE_DATA.send_email = { to, subject, body, template_id?: string (uuid) }`
  - `templateIdsOf(graph: Graph): string[]` in `graph.ts`
  - `sendSource(s, rows): { subject: string; body: string; format: string } | "missing" | null` in `src/email/source.ts`

- [ ] **Step 1: Failing tests**
  - `graph.test.mjs`: `send_email` mit `template_id` und leerem `subject`/`body` → `validate()` meldet nichts. Ohne `template_id` und ohne `subject` → Problem `incomplete` (wie heute). `templateIdsOf()` liefert die `template_id` aller `send_email`-Knoten, ohne Duplikate.
  - `source.test.mjs`: Workflow-Send, dessen Knoten `template_id: "t1"` hat und `templates` enthält `t1` → Betreff/Inhalt/Format der Vorlage. Knoten mit `template_id`, Vorlage fehlt → `"missing"`. Knoten ohne `template_id` → `{ subject, body, format: "rich" }` vom Knoten. Kampagne gelöscht → `null`. Automation `active: false` → `null` (heutiges Verhalten bleibt für nicht umgezogene Sends).
- [ ] **Step 2: Tests laufen lassen** – Run: `npm test` – Expected: FAIL (`templateIdsOf` / `sendSource` nicht definiert).
- [ ] **Step 3: Implementieren**
  - `graph.ts`: `template_id: z.string().uuid().optional()`; `filled("send_email")` = `(!!d.template_id || (!!d.subject && !!d.body))` und die bestehende `to`-Prüfung.
  - `source.ts`: reine Auswahl aus `processEmailQueue` herausziehen, plus Vorlage.
  - `processEmailQueue`: zusätzlich `email_templates` (`id, org_id, subject, body, format`) für alle `template_id` der Batch-Workflows laden, gefiltert auf die `org_id` des Sends. `"missing"` → `status: "failed", error: "Template not found"`.
- [ ] **Step 4: Tests laufen lassen** – Run: `npm test` – Expected: PASS.
- [ ] **Step 5: Commit** – `git commit -m "Automations: send_email can send a template (queue renders it)"`

### Task 3: Workflow-Aktion und Editor

**Files:**
- Modify: `src/automations/server.ts:337-358` (`act`, Fall `send_email`)
- Create: `src/automations/recipient.ts`, Test `src/automations/recipient.test.mjs`
- Modify: `src/app/(app)/automations/[id]/editor.tsx` (Inspector `send_email`, `?node=`), `src/app/(app)/automations/[id]/page.tsx` (Vorlagen laden)
- Modify: `src/api/v1/automations.ts` (Create/Update prüfen `templateIdsOf()` gegen die Org; Catalog liefert `templates: { id, name }[]`)
- Modify: `src/i18n/messages/de.json`, `en.json`

**Interfaces:**
- Consumes: `templateIdsOf`, `NODE_DATA.send_email.template_id` (Task 2), `memberVars`, `contactVars`, `renderMail` (`render.ts`)
- Produces: `recipient(toRaw: string, contact: { email: string | null; unsubscribed_at: string | null } | null, payload: Record<string, unknown>): { queue: true; email: string; contactId: string | null } | { queue: false; to: string } | { skip: string }`

- [ ] **Step 1: Failing test** `recipient.test.mjs`:
  - `"{email}"`, Kontakt mit `a@x.de` → `{ queue: true, email: "a@x.de", contactId: <id> }`.
  - `"{email}"`, kein Kontakt, `payload.email = "B@X.de"` → `{ queue: true, email: "b@x.de", contactId: null }`.
  - `"{contact.email}"`, kein Kontakt, `payload.email` gesetzt → ebenso Queue an `payload.email` (gleiches Verhalten wie die alte E-Mail-Automation).
  - Kein Kontakt, keine `payload.email` → `{ skip: "no email" }`. Kontakt abgemeldet → `{ skip: "unsubscribed" }`.
  - `"team@coppi.de"` → `{ queue: false, to: "team@coppi.de" }`.
- [ ] **Step 2: Test laufen lassen** – Run: `npm test` – Expected: FAIL.
- [ ] **Step 3: Implementieren**
  - `act()`: `recipient()` nutzen. Queue-Zweig schreibt `contact_id` (darf `null` sein) und `vars: ctx.payload`. Direkt-Zweig mit `template_id`: Vorlage der Org laden (fehlt → `throw new Error("template not found")`), mit `renderMail(tpl, { ...payload, ...contactVars(contact, org), ...memberVars(contact) }, { org })` senden. Ohne `template_id` bleibt der heutige Weg.
  - Editor: `<SegmentGroup>` „Vorlage | Schneller Text“ (Artboard C). Vorlage = `<Choice>` der Org-Vorlagen, Mini-Vorschau, Link „Vorlage öffnen →“ auf `/email/templates/<id>`. Wechsel zu „Schneller Text“ löscht `template_id`. Link „Als Vorlage speichern“ legt eine Vorlage aus Betreff/Text an und setzt `template_id`.
  - Editor liest `?node=<id>` und wählt diesen Knoten aus (Link aus „Verwendet in“).
  - API: Create/Update antwortet `400 "Unknown template"`, wenn eine `template_id` nicht zur Org gehört.
- [ ] **Step 4: Tests laufen lassen** – Run: `npm test && npm run lint` – Expected: PASS.
- [ ] **Step 5: Commit** – `git commit -m "Automations: pick a template in the send step, fall back to the event's email without a contact"`

### Task 4: Formular – Vorlage für Bestätigung und Danke-Mail

**Files:**
- Create: `src/forms/confirm.ts`, Test `src/forms/confirm.test.mjs`
- Modify: `src/forms/public.ts:43-60` (Bestätigung), `:173-183` (Danke-Mail), `:216-268` (`confirmOf`, `sendConfirmMail` → nutzen `confirm.ts`)
- Modify: `src/app/(app)/forms/actions.ts:56`, `src/app/(app)/forms/[id]/page.tsx:124-135`, `src/api/v1/forms.ts`
- Modify: `src/i18n/messages/de.json`, `en.json`

**Interfaces:**
- Produces:
  - `type ConfirmMail = { template_id: string } | { subject: string; body: string }`
  - `confirmOf(settings: unknown): ConfirmMail | null` (zieht aus `public.ts` um, gleiche Bedeutung + `template_id`)
  - `confirmProblem(t: { body: string } | null): "forms.confirmNeedsLink" | null`
  - `settings.reply_template_id?: string` (Danke-Mail)
  - `CONFIRM_PLACEHOLDERS` (zieht mit um), `FORM_PLACEHOLDERS = CONFIRM_PLACEHOLDERS ohne confirm_button/confirm_link`

- [ ] **Step 1: Failing test** `confirm.test.mjs`:
  - `confirmOf({ confirm: { template_id: "t1" } })` → `{ template_id: "t1" }`.
  - `confirmOf({ confirm: { subject: "S", body: "B" } })` → `{ subject: "S", body: "B" }` (heutige Daten bleiben gültig).
  - `confirmOf({ confirm: { subject: "", body: "" } })` → `null`.
  - `confirmProblem({ body: "<p>Hi</p>" })` → `"forms.confirmNeedsLink"`; mit `{confirm_button}` oder `{confirm_link}` → `null`.
- [ ] **Step 2: Test laufen lassen** – Run: `npm test` – Expected: FAIL.
- [ ] **Step 3: Implementieren**
  - `sendConfirmMail`: bei `template_id` Vorlage der Org laden und mit ihrem Format rendern (gleiche `vars` wie heute). Fehlt sie → `false` (die Seite sagt schon heute, dass die Mail nicht rausging).
  - Danke-Mail: ist `reply_template_id` gesetzt und die Vorlage da → mit `FORM_PLACEHOLDERS`-Werten rendern; sonst der heutige feste Text.
  - Action + API: `confirmProblem()` beim Speichern einer Vorlage für die Bestätigung; Fehlertext `forms.confirmNeedsLink`. `template_id` gegen die Org prüfen.
  - UI: Artboard D – `<SegmentGroup>` „Vorlage | Schnelle Antwort“, Mini-Vorschau, „Vorlage öffnen →“, „Als Vorlage speichern“. Darunter Auswahl „Danke-Mail: Standardtext | Vorlage“.
- [ ] **Step 4: Tests laufen lassen** – Run: `npm test && npm run lint` – Expected: PASS.
- [ ] **Step 5: Commit** – `git commit -m "Forms: confirmation and thank-you mail can use a template"`

### Task 5: Shop – nur noch Vorlagen

**Files:**
- Modify: `src/shop/server.ts:368-470` (`mailMessage` teilen, `mail()`)
- Modify: `src/shop/fields.ts` (Settings-Parser `mails`), Test `src/shop/fields.test.mjs`
- Modify: Shop-Einstellungen-Seite (Käufer-Mails) und die API der Shop-Einstellungen in `src/api/v1/shop.ts`
- Modify: `src/i18n/messages/de.json`, `en.json`

**Interfaces:**
- Produces:
  - `settings.mails[kind] = { off?: boolean; template_id?: string; message?: string }` (`message` nur noch gelesen, bis der Umzug lief)
  - `SHOP_PLACEHOLDERS = ["name", "email", "org", "number", "total", "amount", "title", "message", "details", "button", "link"]`
  - `{details}` = alles aus `mailMessage` außer der Einleitung; `{message}` = Einleitung + `{details}` (wie heute)

- [ ] **Step 1: Failing test** `fields.test.mjs`: der Settings-Parser nimmt `{ paid: { off: false, template_id: "<uuid>" } }` an und verwirft ein neues `message` (Feld gibt es nicht mehr zum Schreiben); `template_id` muss eine UUID sein.
- [ ] **Step 2: Test laufen lassen** – Run: `npm test` – Expected: FAIL.
- [ ] **Step 3: Implementieren**
  - `mail()`: Vorlage = `conf.template_id` (der Org, sonst null) → sonst die Standard-Vorlage der Org → sonst `builtInTemplate(t)`. `vars` bekommen `amount` und `details`. Fehlt die gewählte Vorlage → roots-Standard (kein Fehler beim Käufer).
  - Einstellungen (Artboard E): pro Anlass Schalter + `<Choice>` „roots-Standard (keine Vorlage)“ + Org-Vorlagen, Link „Öffnen →“, unten „+ Neue Vorlage für den Shop“ (`/email/templates/new?context=shop`). Kein Textfeld.
  - API: `template_id` gegen die Org prüfen, `message` nicht mehr annehmen.
- [ ] **Step 4: Tests laufen lassen** – Run: `npm test && npm run lint` – Expected: PASS.
- [ ] **Step 5: Commit** – `git commit -m "Shop: buyer mails pick a template instead of an own text"`

### Task 6: Umzug im Worker

**Files:**
- Create: `src/email/migrate.ts` (reiner Teil), `src/email/migrate-server.ts` (`migrateMails()`), Test `src/email/migrate.test.mjs`
- Modify: `src/app/api/cron/events/route.ts:41-46` (stündlicher Block)

**Interfaces:**
- Consumes: `migrate_email_automation`, `migrate_shop_mails` (Task 1); `layout`, `validate` (`graph.ts`); `SHOP_PLACEHOLDERS` (Task 5); `builtInTemplate` (`event-mail.ts`)
- Produces:
  - `automationGraph(a: { event_type: string; delay_minutes: number }, templateId: string): { graph: Graph; node: string }`
  - `waitFor(minutes: number): { mode: "for"; amount: number; unit: "minutes" | "hours" | "days" }`
  - `shopTemplates(mails: Record<string, { off?: boolean; message?: string; template_id?: string }>, frame: { subject: string; body: string; format: string }, label: (kind: string) => string, newId: () => string): { templates: { id: string; name: string; subject: string; body: string; format: string }[]; mails: Record<string, { off?: boolean; template_id?: string }> }`
  - `migrateMails(): Promise<{ automations: number; shopTemplates: number; report: string[] }>`

- [ ] **Step 1: Failing test** `migrate.test.mjs`:
  - Ohne Verzögerung: `automationGraph({ event_type: "contact.created", delay_minutes: 0 }, "t")` hat 2 Knoten (Trigger, E-Mail) und 1 Kante.
  - `automationGraph({ event_type: "membership.started", delay_minutes: 1440 }, "t")` → Knoten Trigger `{ event: "membership.started" }`, Warten `{ mode: "for", amount: 1, unit: "days" }`, E-Mail `{ to: "{email}", template_id: "t", subject: "", body: "" }`; `validate(graph)` → `[]`; jeder Knoten hat eine Position.
  - `waitFor(90)` → `{ amount: 90, unit: "minutes" }`; `waitFor(120)` → `{ amount: 2, unit: "hours" }`; `waitFor(525600)` → `{ amount: 365, unit: "days" }`; `waitFor(100_001)` → `{ amount: 1667, unit: "hours" }` (aufgerundet, weil `amount` höchstens 100 000 ist).
  - `shopTemplates({ paid: { message: "Danke {name}!\nBis bald" }, ready: { off: true } }, { subject: "{title}", body: "<p>Hallo</p>{message}", format: "html" }, …)` → eine Vorlage, Body `<p>Hallo</p><p>Danke {name}!<br>Bis bald</p>{details}`; `mails.paid = { template_id: <id> }` ohne `message`; `mails.ready = { off: true }` unverändert.
  - Format `text`: der Text wird roh eingesetzt (`Danke {name}!\nBis bald\n\n{details}`). Sonderzeichen `<` im eigenen Text werden bei `rich`/`html` escaped.
  - Zweiter Lauf mit dem Ergebnis des ersten → keine neue Vorlage.
- [ ] **Step 2: Test laufen lassen** – Run: `npm test` – Expected: FAIL.
- [ ] **Step 3: Implementieren**
  - `migrateMails()` (Service-Rolle): alle `email_automations` mit `workflow_id is null` (max. 200 pro Lauf) → je `crypto.randomUUID()` als Vorlagen-ID, `automationGraph()`, `rpc("migrate_email_automation")`. Danach alle Shop-Einstellungen mit einem `message` in `settings.mails` → Rahmen = Standard-Vorlage der Org oder `builtInTemplate(orgT)`, `shopTemplates()`, `rpc("migrate_shop_mails")`. Jede Zeile im Bericht: Org, alter Name, neuer Workflow/Vorlage, aktiv ja/nein. `console.log` des Berichts.
  - Cron: `await migrateMails().catch(console.error)` im stündlichen Block. Kein Eintrag in `worker_due()` (stündlich reicht).
- [ ] **Step 4: Tests laufen lassen** – Run: `npm test` – Expected: PASS.
- [ ] **Step 5: Probe in Domes** (nicht Coppi), nach `npm run dev` lokal:
  1. In Domes eine E-Mail-Automation `membership.started`, Verzögerung 60 Minuten, aktiv, anlegen (alter Reiter, solange dieser Branch ihn noch hat, sonst per SQL im Supabase-Dashboard).
  2. Eine Mitgliedschaft starten → in `email_sends` steht 1 Zeile `queued` mit `automation_id`.
  3. `npm run worker` → Ergebnis: ein Workflow „<Name>“ (aktiv), eine Vorlage, die Automation `active = false` mit `workflow_id`, die wartende Zeile hat jetzt `workflow_id` + `workflow_node` und weiter `status = queued`.
  4. `npm run worker` noch einmal → keine zweite Vorlage, kein zweiter Workflow.
  5. `send_after` der Zeile per SQL auf jetzt setzen, `npm run worker` → Mail kommt einmal an, mit dem alten Inhalt.
- [ ] **Step 6: Commit** – `git commit -m "Email: move email automations and shop texts to templates (hourly, idempotent)"`

### Task 7: E-Mail-Vorlagen-Bereich, Nav, Kampagnen

**Files:**
- Create: `src/app/(app)/email/templates/page.tsx` (Liste), `src/app/(app)/email/templates/new/page.tsx`, `src/app/(app)/email/templates/[id]/page.tsx` + `editor.tsx` (Client) + `actions.ts`, `loading.tsx`
- Create: `src/email/usage.ts` (rein) + `src/email/usage-server.ts`, Test `src/email/usage.test.mjs`
- Create: `src/email/samples.ts` (Beispieldaten pro Kontext)
- Modify: `src/modules/nav.ts` (Gruppe `communication`), `src/app/(app)/email/automations/page.tsx` (→ `redirect("/email/templates")`), `src/app/(app)/email/settings/page.tsx` (Vorlagen-Abschnitt raus), `src/app/(app)/email/new/page.tsx` (`?template=`), `src/app/(app)/email/views.tsx`, `src/app/(app)/email/actions.ts`
- Modify: `src/search/actions.ts` (⌘K-Treffer auf `/email/templates/<id>`)
- Modify: `src/i18n/messages/de.json`, `en.json` (`nav.emails` → „Kampagnen“, neu `nav.emailTemplates` „E-Mail-Vorlagen“, `nav.emailLog` „Versand“)

**Interfaces:**
- Consumes: `templateIdsOf` (Task 2), `confirmOf` (Task 4), Shop-`settings.mails` (Task 5), `renderMail`, `renderEventMail`
- Produces:
  - `type Usage = { kind: "workflow"; id: string; name: string; active: boolean; node: string } | { kind: "form"; id: string; name: string; field: "confirm" | "reply" } | { kind: "shop"; mailKind: string } | { kind: "event"; id: string; name: string } | { kind: "default" }`
  - `usageOf(templateId: string, rows: { workflows; forms; shop; events; isDefault: boolean }): Usage[]` (rein)
  - `templateUsage(db, orgId): Promise<Map<string, Usage[]>>` (eine Runde, `Promise.all`)
  - `SAMPLES: Record<"member" | "form" | "shop" | "event", Vars>`

- [ ] **Step 1: Failing test** `usage.test.mjs`:
  - Aktiver Workflow mit `send_email.template_id = "t1"` → `[{ kind: "workflow", active: true, node: <id>, … }]`.
  - Gelöschter Workflow (`deleted_at`) zählt nicht.
  - Formular mit `confirm.template_id = "t1"` und `reply_template_id = "t1"` → zwei Einträge.
  - Shop `mails.paid.template_id = "t1"` → `{ kind: "shop", mailKind: "paid" }`.
  - Event mit `email_template_id = "t1"` und `is_default` → beide Einträge.
  - Keine Treffer → `[]`.
- [ ] **Step 2: Test laufen lassen** – Run: `npm test` – Expected: FAIL.
- [ ] **Step 3: Implementieren**
  - Liste (Artboard A): `<DataTable>` Name + Betreff, Format, „Verwendet in“ (grünes Badge bei aktivem Workflow, sonst grau, sonst „nicht verwendet“), Geändert. `<ListToolbar>` mit `<SearchBox>` und `<Segments>` `?use=used|unused`. Primär „+ Neue Vorlage“ → `/email/templates/new` (`?context=shop|form|event` setzt die Beispieldaten).
  - Seite (Artboard B): Formular mit `<SaveBar>`; Format-Schalter über `<EmailBodyField>`. Vorschau rechts: reines `renderMail`/`renderEventMail` im Client mit `SAMPLES[context]`, in `<PaperPreview>` (sandboxed iframe), Breite Desktop 600 px | Handy 375 px. „Test senden“ = Server Action, Betreff `[Test] …`, an die eigene Adresse (vorbelegt). Abschnitt „Verwendet in“ mit Links: Workflow `/automations/<id>?node=<node>` + Badge Aktiv/Inaktiv, Formular `/forms/<id>#confirm`, Shop `/shop/settings#mails`, Event `/events/<id>`. ⋯-Menü: Duplizieren, „Standard für Event-Mails“, Löschen (rot, gesperrt mit Hinweis, wenn `usage.length > 0`).
  - Telefon: `<Segments>` „Bearbeiten | Vorschau“ statt zwei Spalten.
  - Nav: Kampagnen (`/email`), E-Mail-Vorlagen (`/email/templates`), Formulare, Versand (`/email/log`); Zahnrad → `/email/settings`.
  - Kampagne: `/email/new?template=<id>` füllt Betreff, Format, Inhalt vor; Auswahl „Mit Vorlage starten“ im Primär-`more`.
- [ ] **Step 4: Tests und Ansicht prüfen** – Run: `npm test && npm run lint`. Dann `/email/templates` und eine Vorlage bei 375, 768 und 1280 px in hell und dunkel ansehen.
- [ ] **Step 5: Commit** – `git commit -m "Email: templates area with live preview, usage and test send; E-Mails becomes Kampagnen"`

### Task 8: API, MCP, Doku

**Files:**
- Modify: `src/api/v1/email.ts:359-466` (`/email/automation-events`, `/email/automations*` entfernen), `:517-600` (Vorlagen: `usage` in `GET /email/templates/{id}`, `DELETE` → `409 "Template is in use"`, `POST /email/templates/{id}/test` mit `context`)
- Modify: `src/mcp/prompts.ts:23` (Schritt 6: Willkommensmail = Vorlage anlegen + Workflow mit `send_email.template_id`)
- Modify: `src/app/(app)/email/log/page.tsx` (alte Automation-Sends zeigen weiter den Namen; neue zeigen den Workflow)
- Modify: `AGENTS.md` (Absatz **Email**: Vorlagen-Bereich, `template_id` in Workflow/Formular/Shop, E-Mail-Automationen umgezogen, Tabelle bleibt bis zum Abbau), `docs/ux-map/email.json`
- Modify: `src/i18n/messages/de.json`, `en.json` (ungenutzte `email.automation*`-Texte entfernen)

**Interfaces:**
- Consumes: `templateUsage` (Task 7)

- [ ] **Step 1: Endpunkte anpassen** – jede Änderung mit `summary` + `description` (was ändert sich, was wird gesendet).
- [ ] **Step 2: Prüfen** – Run: `npm test && npm run lint && npm run build` (nicht während `next dev`). Expected: alles grün, `/api/docs` zeigt keine `/email/automations`-Pfade mehr.
- [ ] **Step 3: Commit** – `git commit -m "Email: API and MCP use templates; email automation endpoints removed"`

### Release-Reihenfolge

1. Task 1 ist schon mit `db:push` in der Produktions-DB. Sie ändert kein Verhalten (nur neue Spalte + Funktionen).
2. Branch nach `main` mergen → Vercel deployt.
3. Der nächste stündliche Worker-Lauf zieht um. Bis dahin laufen alte E-Mail-Automationen und Shop-Texte unverändert weiter.
4. Danach den Bericht im Vercel-Log prüfen (`migrateMails`).
5. Eigene Aufgabe später: Trigger `email_automations_queue` und Tabelle `email_automations` abbauen, sobald keine Sends mit `automation_id` mehr `queued` sind.
