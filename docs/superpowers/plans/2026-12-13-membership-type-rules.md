# Mitgliedsarten: Vergabe, Laufzeit, zusätzliche Mitgliedschaften – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Den „DJ-Gig“ aus PR #75 durch vier allgemeine Einstellungen an der Mitgliedsart ersetzen: wer vergibt, Kunden dürfen wählen, Laufzeit, läuft zusätzlich (pausiert zahlende Mitgliedschaften).

**Architecture:** Die Regeln leben in der DB (Trigger auf `memberships`: Vergabe-Recht, Laufzeit → `ends_on`, Überschneidung, Pause-Sync über `paused_by`). Die Geld-Regeln sind rein in `src/members/dues.ts` (getestet) und laufen über `applyPauseToDues()` in `src/members/server.ts`. Der Einlass ersetzt den Gig-Button und „Mitgliedschaft hinzufügen“ durch eine Liste „Mitgliedschaft setzen“.

**Tech Stack:** Next.js 16, Supabase (Postgres, RLS), TypeScript, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-13-membership-type-rules-design.md`

## Global Constraints

- Migrationen nur als neue Datei `supabase/migrations/<yyyymmddhhmmss>_<name>.sql`, dann `npm run db:push`. **`db:push` schreibt in die Produktions-DB.** SQL vor dem Push lesen. Kein `apply_migration` über MCP.
- Nach jeder Migration: `npm run db:types`, `npm run db:test` (muss „all checks passed“ ausgeben), MCP `get_advisors`.
- Beiträge (`member_dues`) nie löschen und nie im Betrag ändern: nur Status `cancelled` und neue Zeile.
- Keine Wörter „Gig“ oder „DJ“ in Code, DB oder Texten (Anti-Ziel aus dem Spec).
- Alle Texte in `src/i18n/messages/de.json` und `en.json`. DB-Fehlercodes als `errors.<code>`.
- API = Teil des Features: jede Änderung auch in `src/api/v1/members.ts` / `src/api/v1/pos.ts`.
- Nie in der Org Coppi testen. Tests in Domes.
- Standardwerte der neuen Spalten erhalten das heutige Verhalten: `assign_roles null`, `self_service true`, `term_months null`, `additional false`.
- UI nach `docs/design/app.md`: Einlass zuerst auf 375 px prüfen, `data-confirm` vor Aktionen mit Geld-Folgen.

## Review Focus

1. **Zwei Tipps am gleichen Abend** auf dieselbe Art: Die zweite Verlängerung darf nichts ändern (`meta.door_event`). Test in Task 7.
2. **DJ gelöscht oder gekürzt, nachdem Beiträge storniert wurden:** Der Beitragslauf muss die Perioden wieder abrechnen; der Index darf stornierte Beiträge nicht mitzählen. Test in Task 2 (DB) und Task 5.
3. **Hand-Pause trifft auf zusätzliche Mitgliedschaft:** Eine Pause ohne `paused_by` bleibt unverändert. Test in Task 2.
4. **Full entsteht während DJ läuft** (Einlass oder Backoffice): Full startet pausiert; die Aktivierung am Einlass kostet nur die Aufnahmegebühr. Test in Task 2 (DB) und Task 4 (`activationDues`).
5. **API-Key ohne passende Rolle** legt eine Mitgliedschaft einer Art mit `assign_roles` an: muss mit `type_not_assignable` scheitern. Test in Task 1.

---

### Task 1: Neue Felder an der Mitgliedsart und das Vergabe-Recht (DB)

**Files:**
- Create: `supabase/migrations/20261213120000_membership_type_rules.sql`
- Modify: `supabase/tests/isolation.sql` (Block um Zeile 643, Mitgliedschaften)
- Modify: `src/lib/supabase/types.ts` (generiert)
- Modify: `src/i18n/messages/de.json`, `en.json` (`errors.type_not_assignable`, `errors.role_other_org`)

**Interfaces:**
- Produces: Spalten `membership_types.assign_roles uuid[]`, `self_service boolean not null default true`, `term_months smallint check (term_months between 1 and 120)`, `additional boolean not null default false`. SQL-Funktion `public.can_assign_type(p_org uuid, p_type uuid) returns boolean`. Fehlercode `type_not_assignable`.

- [ ] **Step 1: Assertions in `isolation.sql` schreiben** (im Mitgliedschafts-Block von org A):
  - Art mit `assign_roles = '{<andere Rolle>}'`: Insert als normales Mitglied ohne diese Rolle wirft `type_not_assignable`.
  - Art mit `term_months = 6`, Insert mit `starts_on = '2026-01-31'` ohne `ends_on` → `ends_on = '2026-07-30'`.
  - `assign_roles` mit einer Rollen-ID aus org B wirft `role_other_org`.
  - Rolle löschen → ihre ID ist aus allen `assign_roles` entfernt.
  - `public_form()` einer Membership-Form liefert keine Art mit `self_service = false`.

- [ ] **Step 2: `npm run db:test` ausführen** – Erwartung: FAIL (Spalten fehlen).

- [ ] **Step 3: Migration schreiben**
  - Spalten wie oben. Daten: `term_months = gig_months`, und für Arten mit `gig_months`: `additional = true`, `self_service = false`. `gig_months` bleibt bis Task 7 stehen, damit der Build bis dahin grün bleibt.
  - Daten: `memberships.meta`: Schlüssel `gig_event` in `door_event` umbenennen.
  - Trigger auf `membership_types`: jede ID in `assign_roles` gehört zu `roles` derselben Org, sonst `raise exception 'role_other_org'`.
  - Trigger auf `roles` (after delete): `update membership_types set assign_roles = array_remove(assign_roles, old.id) where org_id = old.org_id`; leere Liste wird `null`.
  - `can_assign_type(p_org, p_type)` (security definer): true für Plattform-Admin, Inhaber-Rolle, `assign_roles is null`; sonst true, wenn die Rolle von `auth.uid()` in der Org in der Liste ist; bei API-Key (`request_api_key()`): die Rolle von `k.created_by`. Ohne Person und ohne Key (Service-Rolle): true (der Server prüft).
  - Trigger `memberships_assign_guard` before insert / update of `type_id`: `if not can_assign_type(new.org_id, new.type_id) then raise exception 'type_not_assignable'`.
  - Trigger `memberships_term` before insert: wenn `new.ends_on is null` und die Art `term_months` hat: `ends_on = starts_on + term_months months − 1 day`.
  - `public_form()` neu anlegen (Basis `20261128140000_prorate_by.sql`), Filter `and t.self_service`.

- [ ] **Step 4: `npm run db:push`, `npm run db:types`, `npm run db:test`** – Erwartung: „all checks passed“. Dann MCP `get_advisors` (security + performance): keine neuen Warnungen.

- [ ] **Step 5: Fehlertexte** `errors.type_not_assignable` („Diese Mitgliedsart darfst du nicht vergeben.“) und `errors.role_other_org` in beiden Sprachdateien.

- [ ] **Step 6: Commit** – `Members: who may assign a membership type, self-service, term (DB)`

---

### Task 2: Überschneidung und Pause-Sync (DB)

**Files:**
- Create: `supabase/migrations/20261213121000_membership_additional_pause.sql`
- Modify: `supabase/tests/isolation.sql`
- Modify: `src/lib/supabase/types.ts` (generiert)

**Interfaces:**
- Consumes: `membership_types.additional` (Task 1).
- Produces: Spalte `memberships.paused_by uuid references memberships on delete set null` (Grant select an `authenticated` wie die anderen Spalten, siehe `MEMBERSHIP_COLS`). SQL-Funktion `public.sync_membership_pauses(p_contact uuid)`. Index `member_dues_period` nur für `status <> 'cancelled'`.

- [ ] **Step 1: Assertions in `isolation.sql`**
  - Full (6000 Cent, `quarter`) + DJ (`additional`) gleichzeitig: Insert klappt. Full hat danach `paused_from` = DJ-Start, `paused_until` = DJ-Ende, `paused_by` = DJ-ID.
  - Zwei normale gleichzeitig: weiter `membership_overlap`. Zwei zusätzliche gleichzeitig: `membership_overlap`.
  - DJ `ends_on` verlängern → `paused_until` folgt. DJ soft delete → Pause von Full ist leer.
  - Trial (0 Cent) + DJ: Trial hat danach keine Pause.
  - Full mit Hand-Pause (`paused_by null`) + DJ: Hand-Pause unverändert.
  - Full **nach** DJ anlegen (DJ läuft): Full startet pausiert bis DJ-Ende.
  - Beitrag (fee, period X) stornieren, dann neuen Beitrag für dieselbe Periode einfügen: klappt.

- [ ] **Step 2: `npm run db:test`** – Erwartung: FAIL.

- [ ] **Step 3: Migration schreiben**
  - `memberships_no_overlap()` neu: die Kollision zählt nur, wenn keine der zwei Arten `additional` ist **oder** beide es sind.
  - `activate_membership()` neu (Basis `20261210110000_form_activation_after_payment.sql`): die Prüfung `overlap` mit derselben Regel.
  - `sync_membership_pauses(p_contact)`: für jede lebende, **zahlende** Mitgliedschaft (eigener `fee_cents` sonst der Art > 0 und Rhythmus ≠ `none`) ohne Hand-Pause: die lebende zusätzliche Mitgliedschaft mit dem spätesten `ends_on`, die sich überschneidet → `paused_from = greatest(zus.starts_on, m.starts_on)`, `paused_until = zus.ends_on`, `paused_by = zus.id`, `pause_reason = null`; keine → alle drei Felder `null` (nur wenn `paused_by is not null`).
  - Trigger after insert / update of `starts_on, ends_on, deleted_at, type_id, contact_id` on `memberships` → `sync_membership_pauses(new.contact_id)` (und `old.contact_id`, wenn er sich ändert). Der Trigger schreibt nur `paused_*`, also keine Schleife.
  - `drop index member_dues_period; create unique index member_dues_period on member_dues (membership_id, period_start) where kind = 'fee' and status <> 'cancelled';`

- [ ] **Step 4: `npm run db:push`, `npm run db:types`, `npm run db:test`, `get_advisors`** – Erwartung: „all checks passed“, keine neuen Warnungen.

- [ ] **Step 5: Commit** – `Members: additional memberships may overlap and pause paying ones (DB)`

---

### Task 3: Welche Mitgliedschaft am Einlass gilt, und Besuche (DB)

**Files:**
- Create: `supabase/migrations/20261213122000_member_door_additional.sql`
- Modify: `supabase/tests/isolation.sql`

**Interfaces:**
- Consumes: `additional`, `paused_by` (Task 1, 2).
- Produces: `member_door_rows()` mit neuer Rangfolge und Besuchszählung; sonst gleiche Rückgabe-Form.

- [ ] **Step 1: Assertions** – Trial (Besuchslimit 4) + DJ laufen: `member_door_rows()` liefert DJ (`type_name`), kein Besuchslimit. Ein Check-in an einem DJ-Tag zählt nach dem Ende von DJ nicht zu den Trial-Besuchen.
- [ ] **Step 2: `npm run db:test`** – Erwartung: FAIL.
- [ ] **Step 3: `member_door_rows()` neu** (Basis `20261128100000_event_types_by_list_series.sql`): `order by x.contact_id, <läuft heute> desc, y.additional desc, <nicht pausiert> desc, x.starts_on desc`. Besuche: zusätzlich `and not exists (zusätzliche Mitgliedschaft des Kontakts, die den Check-in-Tag abdeckt)`.
- [ ] **Step 4: push, types, test, advisors** – Erwartung: „all checks passed“.
- [ ] **Step 5: Commit** – `Door: an additional membership counts first, its days use no trial visits`

---

### Task 4: Geld-Regeln, rein und getestet

**Files:**
- Modify: `src/members/dues.ts`
- Test: `src/members/members.test.mjs`

**Interfaces:**
- Produces:
  - `type Pause` bekommt `paused_by?: string | null`.
  - `periodFee(...)`: Bei `m.paused_by` und teilweise pausierter Periode: tagesgenau, `Math.floor(fee * unpausedDays / periodDays)`, unabhängig von `prorate`.
  - `duesAfterPause(dues: { id: string; kind: string; period_start: string | null; status: string; run_id: string | null }[], m: { starts_on: string; ends_on: string | null } & Pause, fee: number, interval: Interval): { cancel: string[]; add: { period_start: string; amount_cents: number }[]; paidInPause: boolean }`
  - `activationDues(type, startsOn, pause?: Pause)`: mit Pause kein Periodenbeitrag für pausierte Tage, nur Aufnahmegebühr.

- [ ] **Step 1: Tests schreiben**

```js
test("periodFee: pause by an additional membership counts by day", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: "2026-02-10", paused_until: "2026-08-09", paused_by: "x" }
  // Q1 2026 = 90 days, 40 unpaused (1 Jan – 9 Feb)
  assert.equal(periodFee(9000, "quarter", { start: "2026-01-01", end: "2026-03-31" }, m, false), 4000)
  // Q3: 9 Aug paused, 10 Aug – 30 Sep = 52 of 92 days
  assert.equal(periodFee(9200, "quarter", { start: "2026-07-01", end: "2026-09-30" }, m, false), 5200)
})
test("duesAfterPause: open dues inside cancelled, current period re-added pro rata, paid kept", () => {
  const m = { starts_on: "2026-01-01", ends_on: null, paused_from: "2026-02-10", paused_until: "2026-08-09", paused_by: "x" }
  const r = duesAfterPause([
    { id: "q1", kind: "fee", period_start: "2026-01-01", status: "open", run_id: null },
    { id: "q2", kind: "fee", period_start: "2026-04-01", status: "open", run_id: null },
    { id: "q0", kind: "fee", period_start: "2025-10-01", status: "paid", run_id: null },
  ], m, 9000, "quarter")
  assert.deepEqual(r.cancel, ["q1", "q2"])
  assert.deepEqual(r.add, [{ period_start: "2026-01-01", amount_cents: 4000 }])
  assert.equal(r.paidInPause, false)
})
test("duesAfterPause: a due in a SEPA run stays", () => {
  /* run_id gesetzt → nicht in cancel */
})
test("activationDues: paused from the start = entry fee only", () => {
  /* Art 9000/quarter + 2000 Aufnahme, Pause deckt die erste Periode → nur die Aufnahmegebühr */
})
```

- [ ] **Step 2: `npm test -- src/members/members.test.mjs`** – Erwartung: FAIL (`duesAfterPause` fehlt).
- [ ] **Step 3: Implementieren** in `src/members/dues.ts`. `paidInPause` = ein bezahlter Beitrag liegt ganz oder teilweise in der Pause (für den Hinweis „Erstattung über die Bank“).
- [ ] **Step 4: `npm test`** – Erwartung: alle PASS.
- [ ] **Step 5: Commit** – `Members: dues rules for a pause by an additional membership`

---

### Task 5: Beiträge beim Start, Verlängern und Ende der Pause anpassen

**Files:**
- Modify: `src/members/server.ts` (`generateDues`, neu `applyPauseToDues`, Aufrufe in `insertMembership`, `updateMembership`, `endMembership`)
- Modify: `src/app/(app)/members/actions.ts` (Löschen einer Mitgliedschaft), `src/api/v1/members.ts` (Löschen)

**Interfaces:**
- Consumes: `duesAfterPause` (Task 4), `paused_by` (Task 2).
- Produces: `applyPauseToDues(db: Db, orgId: string, contactId: string): Promise<Fail | { cancelled: number; added: number; paidInPause: boolean }>`

- [ ] **Step 1: `generateDues`**: die Abfrage `existing` filtert `.neq("status", "cancelled")`, und die Auswahl lädt `paused_by`.
- [ ] **Step 2: `applyPauseToDues`** – lädt alle lebenden zahlenden Mitgliedschaften des Kontakts mit `paused_by` und ihre Beiträge (ein `Promise.all`), wendet `duesAfterPause` an, setzt `status = 'cancelled'` und fügt die neuen offenen Beiträge ein (Beschreibung wie `generateDues`).
- [ ] **Step 3: Aufrufen** nach jedem Schreiben einer Mitgliedschaft mit Art `additional` oder einer zahlenden, während eine zusätzliche läuft: `insertMembership`, `updateMembership`, `endMembership`, Löschen (App + API). Einfachste Regel: immer aufrufen, wenn der Kontakt eine zusätzliche Mitgliedschaft hat.
- [ ] **Step 4: Prüfen in Domes**: Full (offener Q-Beitrag) + DJ über Backoffice → Q-Beitrag storniert, Anteil neu; DJ löschen → `generateDues` für das Quartal legt den Beitrag wieder an.
- [ ] **Step 5: `npm run lint`, `npm test`** – PASS. **Commit** – `Members: open dues follow a pause by an additional membership`

---

### Task 6: Einstellungen der Mitgliedsart (App + API) und Gig-Felder entfernen

**Files:**
- Modify: `src/app/(app)/members/settings/page.tsx` (Abschnitt „Vergabe“ in `TypeForm`, Listenzeile ohne `gigShort`)
- Modify: `src/app/(app)/members/actions.ts` (Typ speichern: 4 Felder statt `gig_months`)
- Modify: `src/api/v1/members.ts` (`TYPE_COLS`, Schema, Body: 4 Felder statt `gig_months`)
- Modify: `src/app/(app)/members/membership-parts.tsx` (Auswahl der Art: nur vergebbare, `can_assign_type`)
- Modify: `src/app/(app)/forms/[id]/page.tsx` (nur `self_service`)
- Modify: `src/i18n/messages/de.json`, `en.json`

**Interfaces:**
- Consumes: Spalten aus Task 1.
- Produces: Texte `membership.assign.*` (`roles`, `rolesHint`, `selfService`, `term`, `termHint`, `additional`, `additionalHint`).

- [ ] **Step 1: Form** – Rollen via `<MultiSelect>` (Rollen `.eq("org_id", orgId)`, Namen `t.pick(name)`), Checkbox „Kunden dürfen wählen“, `<TypedInput kind="number" min=1 max=120>` „Laufzeit (Monate)“, Checkbox „Läuft zusätzlich“ mit Hinweis aus dem Spec §10.
- [ ] **Step 2: Action + API** lesen und prüfen die 4 Felder (Rollen-IDs als UUID-Liste, leer = `null`). API-Beschreibungen ohne „Gig“/„DJ“.
- [ ] **Step 3: Auswahl der Art** im Backoffice: nur Arten, für die `rpc("can_assign_type", …)` true ist (eine Abfrage über alle Arten, nicht pro Art).
- [ ] **Step 4: Prüfen** im Browser (Domes), 375 px und 1280 px: Art „DJ“ mit Rollen, nicht wählbar, 6 Monate, zusätzlich speichern und neu laden.
- [ ] **Step 5: `npm run lint`** – PASS. **Commit** – `Members: type settings for who assigns, self-service, term, additional`

---

### Task 7: Einlass – Liste „Mitgliedschaft setzen“, Gig-Code entfernen

**Files:**
- Modify: `src/members/door-activate.ts` (neu `doorAssignTypes`, `assignAtDoor`; `startActivation` mit neuer Überschneidungs-Regel; `gigPreview`/`bookGig` löschen)
- Create: `src/members/assign.ts` (rein: `assignPlan`)
- Test: `src/members/assign.test.mjs`
- Delete: `src/members/gig.ts`, `src/members/gig.test.mjs`
- Modify: `src/app/(app)/scan/page.tsx` (Gig-Block und Aktivierungsliste → eine Liste), `src/app/(app)/scan/actions.ts` (`doorGig` → `doorAssign`), `src/app/(app)/scan/scanner.tsx` (Gig-Reste)
- Modify: `src/api/v1/pos.ts` (`/gig` → `GET /pos/members/{contact_id}/types`, `POST /pos/members/{contact_id}/assign`)
- Modify: `src/mcp/names.ts` (`assign` in `DANGER`)
- Create: `supabase/migrations/20261213123000_drop_gig_months.sql` (Index `membership_types_one_gig_type` und Spalte `gig_months` löschen, danach `npm run db:types`)
- Modify: `src/i18n/messages/de.json`, `en.json` (`door.gig.*` → `door.assign.*`)

**Interfaces:**
- Consumes: `can_assign_type`, `additional`, `term_months` (Task 1), `activationDues(type, day, pause)` (Task 4), `applyPauseToDues` (Task 5).
- Produces:
  - `type AssignPlan = { kind: "new"; starts_on: string; ends_on: string | null; pauses: { id: string; until: string }[] } | { kind: "extend"; id: string; ends_on: string } | { kind: "done" } | { kind: "blocked" }`
  - `assignPlan(a: { today: string; eventId: string; type: { id: string; term_months: number | null; additional: boolean }; memberships: { id: string; type_id: string; starts_on: string; ends_on: string | null; additional: boolean; paying: boolean; door_event: string | null }[] }): AssignPlan`
  - `doorAssignTypes(orgId: string, userId: string, eventId: string, contactId: string): Promise<{ id: string; name: string; total: number; plan: AssignPlan }[]>`
  - `assignAtDoor(a: { orgId: string; userId: string; eventId: string; contactId: string; typeId: string }): Promise<{ orderId: string } | { membershipId: string }>` – kostet die Art (oder Aufnahmegebühr) etwas: `startActivation()`; sonst direkt anlegen oder verlängern, `meta.door_event = eventId`, dann `applyPauseToDues`.

- [ ] **Step 1: Tests `assign.test.mjs`**
  - keine Mitgliedschaft, Art 6 Monate → `new`, `ends_on = today + 6 Monate − 1 Tag`.
  - gleiche Art läuft bis 2026-12-31, heute 2026-12-13 → `extend`, `ends_on = 2027-06-30`.
  - gleiche Art, `door_event` = dieses Event → `done`.
  - normale Art, normale läuft → `blocked`.
  - zusätzliche Art, Full läuft (`paying`) → `new` mit `pauses = [{ id: full, until: ends_on }]`.
  - zusätzliche Art, Trial läuft (nicht `paying`) → `new`, `pauses = []`.
- [ ] **Step 2: `npm test -- src/members/assign.test.mjs`** – Erwartung: FAIL.
- [ ] **Step 3: `assignPlan` implementieren**, dann `doorAssignTypes` (aktive Arten, `can_assign_type` für die Rolle der Person – die Service-Rolle hat keine Person, darum die Rolle aus `org_members` laden und dieselbe Regel in TS prüfen) und `assignAtDoor`.
- [ ] **Step 4: Einlass-Karte**: eine Liste, pro Art eine Zeile mit Vorschau (`door.assign.new|extend|pause|done|blocked`) und `<SubmitButton data-confirm="door.assign.confirm">`. Aktion `doorAssign` prüft `tickets.scan`. Gig-Block und alte Aktivierungsliste entfernen.
- [ ] **Step 5: API** – beide Endpunkte mit `summary` + `description` (was sich ändert, dass Beiträge storniert werden können), `tickets.scan`, Modul `members`. `/gig` entfernen. `DANGER` um `assign` erweitern.
- [ ] **Step 6: Migration `drop_gig_months`** – `db:push`, `db:types`, `db:test`. `grep -rn gig_months src` gibt nichts mehr aus.
- [ ] **Step 7: `npm test`, `npm run lint`** – PASS. Prüfen im Browser (Domes) bei 375 px: neu, verlängern, zweiter Tipp am gleichen Abend („done“), Full + DJ (Full pausiert), Trial + DJ (Trial läuft).
- [ ] **Step 8: Commit** – `Door: set a membership from a list on the person's card (replaces the gig button)`

---

### Task 8: Gültige Mitgliedschaft überall gleich wählen, Anzeige am Kontakt

**Files:**
- Modify: `src/portal/sections/members.tsx:20-30`, `src/app/s/[site]/portal/actions.ts:60-75`, `src/payments/label.ts:15-20`, `src/automations/server.ts:250-260`
- Modify: `src/members/assign.ts` (neu `pickCurrent`)
- Modify: `src/app/(app)/contacts/[id]/page.tsx` (Zeile ~148 `current`, Abschnitt Mitgliedschaften ~419)
- Modify: `src/app/(app)/members/[id]/page.tsx` (Header-Meta der Pause)
- Test: `src/members/assign.test.mjs`

**Interfaces:**
- Produces: `pickCurrent<T extends { starts_on: string; ends_on: string | null; paused_from?: string | null; paused_until?: string | null; additional?: boolean }>(ms: T[], today: string): T | null` – Rangfolge wie Spec §6.

- [ ] **Step 1: Test** – `pickCurrent` mit Full (pausiert) + DJ → DJ; mit Trial + DJ → DJ; nur beendete → neueste.
- [ ] **Step 2: FAIL prüfen, dann implementieren**; die vier Stellen laden alle lebenden Mitgliedschaften des Kontakts (mit `membership_types(additional)`) und nehmen `pickCurrent` statt `limit(1)`.
- [ ] **Step 3: Anzeige** – Kontaktseite zeigt alle laufenden und künftigen Mitgliedschaften. Pausiert mit `paused_by`: Badge/Meta „Pausiert bis {date} – wegen {type}“ mit Link. Zusätzliche: „Pausiert {type} {member_no} bis {date}“. Bezahlter Beitrag in der Pause: Hinweis „Bezahlt bis … – Erstattung über die Bank“.
- [ ] **Step 4: `npm test`, `npm run lint`; Browser** (Domes, 375 + 1280 px): Kontakt mit Full + DJ.
- [ ] **Step 5: Commit** – `Members: one rule for the current membership, pauses visible on the contact`

---

### Task 9: Doku und Abschluss

**Files:**
- Modify: `AGENTS.md` (Absatz „Door → Kontakte“: Gigs-Satz ersetzen durch die vier Einstellungen und die Einlass-Liste; Absatz „Members“: `paused_by`, `additional`)
- Modify: `src/i18n/messages/*.json` (`activity.tables` falls nötig)

- [ ] **Step 1: AGENTS.md** aktualisieren (kurz, wie der Rest).
- [ ] **Step 2: `npm run lint`, `npm test`, `npm run build`** – alle PASS. (Kein `build`, während `next dev` läuft.)
- [ ] **Step 3: Domes konfigurieren** – Art DJ: Einlass + Admin, nicht wählbar, 6 Monate, zusätzlich.
- [ ] **Step 4: Commit + PR** – Text nach den STE-Regeln, `Refs #16`.

## Manueller Testplan (für den PR)

1. Mitglieder → Einstellungen → DJ öffnen: Rollen, Kunden wählen aus, 6, Läuft zusätzlich an. Speichern.
2. Öffentliches Mitgliedsformular öffnen: DJ erscheint nicht.
3. Einlass → Person mit Full → „Mitgliedschaft setzen“ → DJ → bestätigen. Kontakt öffnen: Full „Pausiert bis … – wegen DJ“.
4. Gleiche Person, gleicher Abend, DJ noch einmal: Zeile zeigt „schon gesetzt“.
5. Person mit Trial → DJ setzen: Trial läuft weiter, Einlass zeigt DJ, Besuche bleiben gleich.
