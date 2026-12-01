# Pre-Trial als Kontakt-Tag, Aktivierung an der Tür – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Tür aktiviert einen Kontakt mit einem Tag gegen Zahlung in eine Mitgliedsart (einmal pro Person und Art). Die Mitgliedschaft entsteht erst nach der Zahlung.

**Architecture:** Neue Spalte `membership_types.door_tag`. `member_door_search` liefert pro Treffer die Arten, in die die Tür aktivieren kann. Die Aktivierung ist eine Tür-Bestellung (`pay_orders`, Quelle `members`, `metadata.door = true`, `metadata.activate`), kassiert über das vorhandene `payAtDoor()`. Bezahlt → Fulfilment `members.onPaid` ruft die Datenbankfunktion `activate_membership(p_order)`: legt in einer Transaktion Mitgliedschaft + bezahlte Beiträge an, entfernt den Tag, ist idempotent.

**Tech Stack:** Next.js 16 (Server Actions), Supabase Postgres (definer-Funktionen, RLS), zod (Key-API), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-01-pre-trial-door-activation-design.md` · Issue [#54](https://github.com/giwdal/roots/issues/54)

## Global Constraints

- Kein „Coppi“, „Trial“, „Pre-Trial“ oder „Probe“ in Code-Bezeichnern, SQL oder Texten. Generisch: „Tag“, „Mitgliedsart“, „aktivieren“.
- Jede UI-Zeichenkette in `src/i18n/messages/de.json` und `en.json`.
- Schema nur über eine neue Datei `supabase/migrations/20261201120000_door_activation.sql`, dann `npm run db:push`, `npm run db:types`, `npm run db:test` („all checks passed“), MCP `get_advisors`.
- `db:push` trifft die Produktions-Datenbank (Memory „No second FK“): keine Änderung an Embeds/FKs.
- Nie in Coppi testen. Manuelle Tests nur in der Org Domes.
- `npm run build` nicht, während `next dev` läuft (Memory). `npm run lint` und `npm run build` vor dem letzten Commit.
- Commits ohne KI-Angabe (AGENTS.md). Der letzte Commit enthält `Fixes #54`.
- Recht für alles an der Tür: `tickets.scan` + Modul `members` an.
- Die Tür zeigt nur Kontakte mit `door_tag` einer aktiven Art. Keine anderen Kontakte (Anti-Ziel aus der Spec).

## Review Focus

1. **Zahlung abgebrochen oder abgelehnt** (QR verfällt, Terminal lehnt ab, `cancel`): keine Mitgliedschaft, der Tag bleibt. → Test in Task 1 (Funktion auf nicht bezahlte Bestellung).
2. **Webhook kommt zweimal** (`onPaid` doppelt): genau eine Mitgliedschaft, gleiche Beiträge. → Test in Task 1.
3. **Kontakt mit Tag hat schon eine aktive Mitgliedschaft einer anderen Art** (z. B. Full): keine Aktivierung angeboten, Start wird abgelehnt. → Test in Task 1 (Suche) und Task 3 (Server).
4. **Frühere Mitgliedschaft dieser Art liegt im Papierkorb**: zählt nicht, Aktivierung wird angeboten. → Test in Task 1.
5. **Preis 0**: Aktivierung läuft über Bar (Betrag 0) sofort durch, keine Kassenbuchung. → Test in Task 2 (leere Beitragsliste) und manueller Test in Task 6.

---

### Task 1: Datenbank – Spalte, Suche, Aktivierungsfunktion

**Files:**
- Create: `supabase/migrations/20261201120000_door_activation.sql`
- Modify: `supabase/tests/isolation.sql` (Block nach den `member_door`-Tests, ab ca. Zeile 1420, gleicher Stil)
- Modify (generiert): `src/lib/supabase/types.ts`

**Interfaces:**
- Produces:
  - `membership_types.door_tag text null` (check: `door_tag is null or length(trim(door_tag)) between 1 and 50`)
  - `public.member_door_search(p_event uuid, p_q text) returns table (contact_id uuid, name text, member_no text, door_types uuid[], door_used uuid[])`
  - `public.activate_membership(p_order uuid) returns uuid` (Mitgliedschafts-ID oder null)
  - `pay_orders.metadata.activate` = `{ contact_id, type_id, starts_on, dues: [{ kind: "entry"|"fee", description, amount_cents }] }`

- [ ] **Step 1: Tests in `isolation.sql` schreiben**

  In der Test-Org: Kontakt `c` mit Tag `'door'`, Art `ty` mit `door_tag = 'door'`, Event `e`, eine bezahlte Bestellung `o` mit `metadata = {door: true, activate: {contact_id: c, type_id: ty, starts_on: <heute>, dues: [{kind: 'entry', description: 'x', amount_cents: 1000}]}}`.
  ```sql
  assert not has_function_privilege('authenticated', 'public.activate_membership(uuid)', 'execute'), 'activate_membership: service role only';
  assert ty = any((select door_types from public.member_door_search(e, '<name von c>'))), 'tagged contact offered';
  -- Review Focus 1: offene Bestellung o2 → nichts passiert
  assert public.activate_membership(o2) is null and not exists (select 1 from public.memberships where contact_id = c), 'unpaid: no membership';
  v_m := public.activate_membership(o);
  assert public.activate_membership(o) = v_m, 'idempotent';                       -- Review Focus 2
  assert (select count(*) from public.memberships where contact_id = c) = 1, 'one membership';
  assert (select count(*) from public.member_dues where membership_id = v_m and status = 'paid') = 1, 'dues paid';
  assert not ('door' = any((select tags from public.contacts where id = c))), 'tag removed';
  -- Nur einmal: Tag wieder setzen, Mitgliedschaft beenden
  assert ty = any((select door_used from public.member_door_search(e, '<name>'))) and not ty = any((select door_types from public.member_door_search(e, '<name>'))), 'used once';
  -- Review Focus 4: Mitgliedschaft per soft_delete in den Papierkorb → wieder in door_types
  -- Review Focus 3: zweiter Kontakt c2 mit Tag + aktiver Mitgliedschaft einer anderen Art → door_types leer
  ```
  Das Org-Isolation-Muster wie die Nachbarblöcke: `member_door_search` mit einem Event der anderen Org wirft `not_allowed`.

- [ ] **Step 2: `npm run db:test` ausführen – FAIL** (Funktion/Spalte fehlt).

- [ ] **Step 3: Migration schreiben**
  - `alter table public.membership_types add column door_tag text` + Check-Constraint.
  - `drop function public.member_door_search(uuid, text)` (Rückgabetyp ändert sich), dann neu: gleiche Rechteprüfung wie heute (`20261118120000_contact_custom_search.sql`). Treffer = Kontakte der Org (nicht gelöscht), die Suchtext treffen (Name, Firma, E-Mail, `custom_search`, Mitgliedsnummer) **und** (eine nicht gelöschte Mitgliedschaft haben **oder** einen `door_tag` einer aktiven Art der Org in `tags` haben). `member_no` = die der neuesten Mitgliedschaft (left join lateral). `door_types` = Arten mit `door_tag = any(c.tags)`, aktiv, ohne nicht gelöschte Mitgliedschaft dieser Art, und nur wenn der Kontakt **keine** aktive Mitgliedschaft hat (`starts_on <= heute`, `ends_on` null oder ≥ heute). `door_used` = Arten mit passendem Tag, für die es eine nicht gelöschte Mitgliedschaft gibt. Beide `'{}'` statt null. `revoke … from public, anon` wie heute.
  - `activate_membership(p_order uuid)`: `security definer`, `search_path = ''`. Bestellung `for update` sperren. Nicht `paid` oder kein `metadata.activate` → `return null`. `metadata ? 'membership_id'` → diese ID zurückgeben. Gibt es schon eine nicht gelöschte Mitgliedschaft dieser Art für den Kontakt → `metadata.activate_failed = 'used'` setzen, `return null`. Sonst: Mitgliedschaft einfügen (`org_id` der Bestellung, Kontakt, Art, `starts_on` aus metadata), je Eintrag in `dues` eine `member_dues`-Zeile (`kind`, `description`, `amount_cents`, `due_on = starts_on`, `status = 'paid'`, `paid_on` = heute Europe/Berlin), Tag `array_remove(tags, door_tag)` am Kontakt, `metadata` um `membership_id` und `due_ids` ergänzen (damit `duesRefunded()` bei Erstattung greift). `revoke execute … from public, anon, authenticated`.

- [ ] **Step 4: `npm run db:push`, `npm run db:types`, `npm run db:test` – PASS** („all checks passed“). MCP `get_advisors` (security + performance) ohne neue Meldung.

- [ ] **Step 5: Commit** – `git add supabase/ src/lib/supabase/types.ts && git commit -m "Members: door tag on membership types, activation function and door search (#54)"`

---

### Task 2: Pure Beitragsliste für die Aktivierung

**Files:**
- Modify: `src/members/dues.ts` (neben `firstPayment`)
- Test: `src/members/members.test.mjs`

**Interfaces:**
- Consumes: `firstPayment(type, startsOn)` (vorhanden)
- Produces: `activationDues(type: { fee_cents: number; interval: string; prorate: boolean; prorate_by: string; entry_fee_cents: number }, startsOn: string): { kind: "entry" | "fee"; amount_cents: number; period_start: string | null }[]` – Eintrittsgebühr zuerst (nur > 0), dann erster Beitrag (nur mit Periode und > 0).

- [ ] **Step 1: Test schreiben**
  ```js
  test("activation dues: entry fee, first fee, nothing for free types", () => {
    const one = { fee_cents: 0, interval: "none", prorate: false, prorate_by: "months", entry_fee_cents: 1000 }
    assert.deepEqual(activationDues(one, "2026-12-15"), [{ kind: "entry", amount_cents: 1000, period_start: null }])
    const q = { fee_cents: 3000, interval: "quarter", prorate: true, prorate_by: "thirds", entry_fee_cents: 0 }
    const p = firstPayment(q, "2026-12-15")
    assert.deepEqual(activationDues(q, "2026-12-15"), [{ kind: "fee", amount_cents: p.fee, period_start: p.period.start }])
    assert.deepEqual(activationDues({ ...one, entry_fee_cents: 0 }, "2026-12-15"), [])
  })
  ```
- [ ] **Step 2: `npm test` – FAIL** (`activationDues` nicht exportiert).
- [ ] **Step 3: `activationDues` in `src/members/dues.ts` implementieren** (auf `firstPayment` aufbauen).
- [ ] **Step 4: `npm test` – PASS.**
- [ ] **Step 5: Commit** – `Members: activation dues from the type's first payment (#54)`

---

### Task 3: Server – Aktivierung starten, Fulfilment, QR-Rücksprung

**Files:**
- Create: `src/members/door-activate.ts`
- Modify: `src/payments/fulfilment.ts:35` (Handler `members`)
- Modify: `src/tickets/door.ts` (`payAtDoor`: `successUrl`)
- Modify: `src/i18n/messages/de.json`, `en.json` (Schlüssel unter `door.activate.*`)

**Interfaces:**
- Consumes: `activationDues` (Task 2), `activate_membership` (Task 1), `createOrder`, `payAtDoor`, `periodLabel`, `orgT`
- Produces: `startActivation(a: { orgId: string; eventId: string; contactId: string; typeId: string; soldBy: string | null }): Promise<string>` (Bestell-ID). Wirft Nachrichten-Schlüssel: `door.activate.notAllowed` (Kontakt/Art nicht in der Org, Tag fehlt, Art inaktiv oder ohne `door_tag`, Kontakt hat aktive Mitgliedschaft), `door.activate.used` (nicht gelöschte Mitgliedschaft dieser Art vorhanden).

- [ ] **Step 1: `startActivation` implementieren.** Service-Rolle (`createAdminClient`), jede Abfrage mit `org_id` gefiltert. Prüfungen wie oben (gleiche Regeln wie `door_types` in Task 1). `starts_on` = heute Europe/Berlin. Beitragszeilen aus `activationDues`; Beschreibung: `membership.entryFeeText` bzw. `` `${type.name} ${periodLabel(...)}` `` wie `firstDues()` in `src/forms/public.ts`. `createOrder({ orgId, sourceModule: "members", sourceId: eventId, customerEmail, customerName, metadata: { door: true, sold_by: soldBy, activate: {...} }, items })`. Bei Preis 0 eine Position mit 0 € (Beschreibung = Name der Art), damit `collect()` sofort bezahlt.
- [ ] **Step 2: Fulfilment.** `members.onPaid`: hat `metadata.activate` → `createAdminClient().rpc("activate_membership", { p_order: o.id })`, sonst `duesPaid(o)`. `onRefunded` bleibt `duesRefunded` (die Funktion schreibt `due_ids`).
- [ ] **Step 3: QR-Rücksprung.** In `payAtDoor`: ohne `meta.ticket_token` → `successUrl` = `siteUrl(slug, "/portal", site_domain)`.
- [ ] **Step 4: Texte** `door.activate.{action, used, notAllowed, done, failedUsed}` in `de.json` + `en.json`. Beispiele: `action` „Aktivieren: {type} · {price}“, `used` „{type} schon genutzt“, `done` „Aktiviert: {name}“, `failedUsed` „Bezahlt, aber {type} war schon genutzt. Geld zurückgeben.“
- [ ] **Step 5: `npm test` und `npx tsc --noEmit` – PASS.**
- [ ] **Step 6: Commit** – `Members: start a door activation and create the membership once paid (#54)`

---

### Task 4: Mitgliedsart – Feld `door_tag` in App und API

**Files:**
- Modify: `src/app/(app)/members/actions.ts:221` (`saveType`)
- Modify: `src/app/(app)/members/settings/page.tsx` (Formular der Art, nach dem Besuchslimit)
- Modify: `src/api/v1/members.ts:31-80` (`MembershipType`, `TYPE_COLS`, `TypeInput`, `typeRow`)
- Modify: `de.json`, `en.json` (`membership.doorTag`, `membership.doorTagHint`, `membership.doorTagNone`)

**Interfaces:**
- Produces: API-Feld `door_tag: string | null` an `/membership-types` (lesen + schreiben). Beschreibung: „Contacts with this tag can be activated into this type at the door (once per person and type, after payment). null = no activation at the door.“

- [ ] **Step 1: App.** `<Choice name="door_tag">` mit „Keine“ + den Tags der Org (`rpc("contact_tags")`, wie `src/app/(app)/contacts/page.tsx`). `saveType` liest den Wert: leer/„none“ → null, sonst getrimmt, max. 50 Zeichen. Hinweistext unter dem Feld. In der Liste der Arten (Zeile ~66) eine kurze Angabe, wenn gesetzt.
- [ ] **Step 2: API.** `door_tag: z.string().trim().min(1).max(50).nullable()` in `TypeInput`, Spalte in `TYPE_COLS` und `MembershipType`, `typeRow` schreibt sie.
- [ ] **Step 3: `npx tsc --noEmit` und `npm run lint` – PASS.**
- [ ] **Step 4: Commit** – `Members: door tag setting on membership types, app and API (#54)`

---

### Task 5: Tür – Aktivieren im Tab „Mitglieder“ und API-Endpunkt

**Files:**
- Create: `src/app/(app)/scan/door-activate.tsx` (Client-Komponente)
- Modify: `src/app/(app)/scan/actions.ts` (neue Action `doorActivate`)
- Modify: `src/app/(app)/scan/page.tsx:467-512` (`Members`), `:433-460` („Alle“-Zeile: Hinweis statt Mitgliedsnummer)
- Modify: `src/api/v1/pos.ts` (neuer Endpunkt)

**Interfaces:**
- Consumes: `startActivation` (Task 3), `payResult`/`doorPay`/`doorStatus`/`doorCancel` (vorhanden in `actions.ts`), `admitMember(eventId, contactId)`, `member_door_search` mit `door_types`/`door_used` (Task 1), `activationDues` (Task 2) für den angezeigten Preis
- Produces:
  - `doorActivate(eventId: string, contactId: string, typeId: string, method: DoorMethod): Promise<DoorPay>` – `requirePerm("tickets.scan")`, Modul `members` an, IDs als UUID geprüft, Fehler über `doorError`.
  - `POST /pos/members/{contact_id}/activate`, Recht `tickets.scan`, Tag `POS`, Body `{ event_id: uuid, type_id: uuid, method: Method }` strict, Antwort `Pay` (wie `/pos/sales`), Status 201. Summary „Activate a tagged contact into a membership type at the door“. Description: Bestellung, Kassieren wie `/pos/sales`, Mitgliedschaft erst nach Zahlung, einmal pro Person und Art, Status/erneut kassieren/abbrechen über `/pos/sales/{id}…`, danach Einlass über den Mitglieder-Check-in. „Money.“ Der Pfad enthält `/activate` → `DANGER` in `src/mcp/names.ts` greift schon, keine Änderung dort.

- [ ] **Step 1: `Members` erweitern.** Ist `who` ein Treffer mit `door_types.length > 0`: statt `<MemberCard>` die Komponente `<DoorActivate eventId contactId name options methods provider />` (Optionen = Art-ID, Name, Preis aus `activationDues`; Zahlarten/Provider wie beim Verkauf-Tab aus `doorOffer`). Mit `door_used` und ohne `door_types`: Hinweis `door.activate.used`. In der Trefferliste statt Mitgliedsnummer `door.activate.action`.
- [ ] **Step 2: `DoorActivate`.** Mehrere Arten → zuerst Art wählen (`<SegmentGroup>`). Je Zahlart ein Knopf (≥ 44 px hoch). Ablauf wie in `door-sale.tsx`: bezahlt → `admitMember(eventId, contactId)` → Erfolg `door.activate.done` + `router.refresh()`; wartend → QR bzw. Terminal-Hinweis, alle 2 s `doorStatus`; fehlgeschlagen → erneut (`doorPay`) oder abbrechen (`doorCancel`). Ist nach „bezahlt“ keine Mitgliedschaft entstanden (`admitMember` liefert `not_member`), Text `door.activate.failedUsed`. Kein Offline-Modus.
- [ ] **Step 3: API-Endpunkt** in `src/api/v1/pos.ts`: Event der Org prüfen (`eventOf`), `startActivation` + `payAtDoor`, Fehler über `fail(e)`.
- [ ] **Step 4: `npx tsc --noEmit`, `npm run lint`, `npm test` – PASS.**
- [ ] **Step 5: Commit** – `Door: activate a tagged contact into a membership type (#54)`

---

### Task 6: Prüfung in Domes und Abschluss

**Files:** keine neuen. Optional `docs/superpowers/plans/2026-11-17-domes-testdaten.md` (Persona P01 auf Tag umstellen).

- [ ] **Step 1: Domes einrichten** (App oder MCP `roots-dome-test`): Art „Probe“ mit `door_tag` „Pre-Trial“ und Eintrittsgebühr 10 €; Kontakt P01 (Paula Probe) mit Tag „Pre-Trial“, ohne Mitgliedschaft.
- [ ] **Step 2: Tür bei 375 px** (`/scan`, Tab „Mitglieder“): Paula suchen → „Aktivieren: Probe · 10,00 €“ → Bar → „Aktiviert“. Prüfen: Mitgliedschaft ab heute, Beitrag bezahlt, Tag weg, Besuch 1 gezählt, Kassenbuch +10 €.
- [ ] **Step 3: Nur einmal:** Mitgliedschaft beenden, Tag wieder setzen → Tür zeigt „Probe schon genutzt“. Mitgliedschaft in den Papierkorb → Aktivieren erscheint wieder (Review Focus 4).
- [ ] **Step 4: Abbruch:** zweiter Kontakt, QR wählen, abbrechen → keine Mitgliedschaft, Tag bleibt (Review Focus 1). Art mit Eintrittsgebühr 0 → sofort aktiviert, keine Kassenbuchung (Review Focus 5).
- [ ] **Step 5: 768 px und 1280 px, hell + dunkel** kurz ansehen.
- [ ] **Step 6: `npm run lint` und `npm run build` (dev-Server vorher stoppen) – PASS.**
- [ ] **Step 7: Commit + Issue** – letzter Commit mit `Fixes #54`. Die Coppi-Einrichtung (Formular, `door_tag`, Art „Pre-Trial“ deaktivieren) bleibt als Checkliste in #54 und wird nach dem Deploy gemacht, nicht in diesem Plan.
