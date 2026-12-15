# Zusätzliche Mitgliedschaft ohne automatische Pause – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die automatische Pause und die Beitrags-Neuberechnung aus #76 verschwinden aus dem Kern. Die Beitragsfreiheit für Full-Mitglieder (DJ) übernimmt Automation D über `memberships.fee_free_until`.

**Architecture:** `membership_types.additional` heißt nur noch „darf neben einer anderen Mitgliedschaft laufen und zählt an der Tür zuerst“. Pause und Beitragsregel gibt es nicht mehr im Code. Die Hand-Pause (`paused_from`/`paused_until`) bleibt unverändert. Beitragsfreiheit läuft über die vorhandene Spalte `fee_free_until`, die `billable()` und `generateDues()` schon beachten.

**Tech Stack:** Next.js 16, Supabase (Postgres, RLS), TypeScript, `node --test`, roots-Automationen (MCP `roots-domes-testverein`).

**Spec:** Issue #78 (Vorschlag von Daniel, mit Kommentaren vom 14.12.2026) und `docs/superpowers/specs/2026-12-13-membership-type-rules-design.md` (Stand vor dem Umbau, nur auf Branch `worktree-feat-membership-type-rules` / in `origin/main` ab 43dbf38).

## Global Constraints

- Arbeit in einem **eigenen Worktree-Branch von `origin/main`** (nicht auf `feat/automation-load-json`). Andere Sessions bleiben unberührt.
- Entscheidung des Auftraggebers: **Edge Cases wirken erst ab dem nächsten Zahlungslauf.** Offene Beiträge werden nie neu berechnet oder storniert. Ein Full, das erst während DJ entsteht, ist nicht automatisch befreit.
- Geld: Beiträge werden nie gelöscht. Dieser Plan ändert **keine** bestehenden `member_dues`-Zeilen.
- Schema nur über neue Migration `supabase/migrations/<yyyymmddhhmmss>_<name>.sql`, danach `npm run db:push`. Der Push trifft die Produktions-DB: **erst nach ausdrücklichem Ja des Nutzers.** Keine angewendete Migration ändern.
- Nach dem Schema: `npm run db:types`, `npm run db:test` (muss „all checks passed“ drucken), MCP `get_advisors` (security + performance).
- Kein Wort „DJ“ oder „Coppi“ im Code. Coppi und DJ sind Konfiguration (Mitgliedsart + Automation).
- Texte nur in `src/i18n/messages/de.json` und `en.json`, beide gleichzeitig.
- `npm run build` nie starten, während `next dev` läuft.
- Test in **Domes**, nie in Coppi. In Coppi darf nur eine **inaktive** Automation angelegt werden.
- Commit-Messages englisch, Anhang laut Session-Vorgabe; keine KI-Hinweise im PR-Text.

## Review Focus

- **Bestehende automatische Pausen (`paused_by` gesetzt):** Migration wandelt sie in Hand-Pausen um (Daten bleiben, Grund = Name der Art). Es ändert sich kein Betrag.
- **Hand-Pause mitten in einer Periode:** `periodFee()` rechnet wieder voll (Stand vor #76). Nur Perioden ganz in der Pause entfallen.
- **Full entsteht während DJ:** zahlt die erste Periode normal. `activationDues()` kennt keine Pause mehr.
- **Spalte `fee_free_until` schon später als die Formel:** `max(...)` in Automation D darf sie nie verkürzen (Verlängerungs-Lauf in Domes testen).
- **`additional` umschalten bei laufenden Mitgliedschaften:** bleibt gesperrt (`errors.type_in_use_additional`), weil sonst zwei normale Mitgliedschaften überlappen könnten.
- **API-Clients:** `paused_by` fällt aus der Antwort von `/members`. OpenAPI und MCP ziehen das automatisch nach.

---

## File Structure

| Datei | Änderung |
|---|---|
| `supabase/migrations/<ts>_drop_automatic_pause.sql` | neu: Pausen umwandeln, Trigger/Funktionen/Spalten löschen |
| `supabase/tests/isolation.sql` | Block „Additional memberships … pause“ ersetzen |
| `src/members/dues.ts` | `Pause` ohne `paused_by`, `periodFee` ohne Tagesrechnung, `duesAfterPause` löschen, `firstPayment`/`activationDues` ohne `pause` |
| `src/members/members.test.mjs` | Pause-Tests ersetzen |
| `src/members/server.ts` | `applyPauseToDues`, `repriceLogged`, `resyncType` löschen, `typeChange` kürzen, `generateDues` bereinigen |
| `src/app/(app)/members/actions.ts`, `src/api/v1/members.ts`, `src/automations/server.ts`, `src/payments/fulfilment.ts`, `src/members/door-activate.ts` | Aufrufe entfernen |
| `src/members/pause-note.ts` | löschen |
| `src/app/(app)/contacts/[id]/page.tsx`, `src/app/(app)/members/[id]/page.tsx`, `src/portal/sections/members.tsx` | Pause-Hinweise entfernen |
| `src/members/assign.ts`, `src/members/assign.test.mjs`, `src/app/(app)/scan/door-activate.tsx`, `src/api/v1/pos.ts` | `pauses` aus der Vorschau entfernen |
| `src/i18n/messages/de.json`, `en.json` | Pause-Texte löschen, `additionalHint` ändern |
| `AGENTS.md` | Abschnitt Members/Door: keine automatische Pause, Automation D |

---

### Task 1: Datenbank – automatische Pause entfernen

**Files:**
- Create: `supabase/migrations/<yyyymmddhhmmss>_drop_automatic_pause.sql` (Zeitstempel nach der neuesten Datei auf `origin/main`, aktuell `20261213123000`)
- Modify: `supabase/tests/isolation.sql` (Block ab Kommentar „Additional memberships: may overlap a normal one and pause it“)

**Interfaces:**
- Consumes: Spalten `memberships.paused_by`, `member_dues.cancel_reason`; Trigger `memberships_sync_pauses`, `membership_types_sync_pauses`; Funktionen `sync_membership_pauses(uuid)`, `memberships_sync_pauses()`, `membership_types_sync_pauses()`.
- Produces: Schema ohne diese Objekte. `memberships.paused_from/paused_until/pause_reason` bleiben. Trigger `memberships_no_overlap` und Index `member_dues_period` bleiben unverändert.

- [ ] **Step 1: Bestand prüfen (nur lesen).** Per Supabase-MCP `execute_sql` auf dem Projekt: `select org_id, count(*) from public.memberships where paused_by is not null and deleted_at is null group by 1;` Ergebnis im Plan-PR festhalten (Domes hat mindestens eine Zeile vom Test am 14.12.).
- [ ] **Step 2: Failing test schreiben.** In `isolation.sql` den Pause-Block ersetzen durch: Überlappungs-Asserts bleiben (`two additional` und `two normal` werfen `membership_overlap`); neu: nach `insert … DJ` (additional, 0 €) neben einer bezahlten Full-Mitgliedschaft gilt `assert (select paused_from is null from public.memberships where id = v_m1), 'an additional membership pauses nothing'`; neu: `assert not exists (select 1 from information_schema.columns where table_schema='public' and table_name='memberships' and column_name='paused_by'), 'paused_by is gone'` und dasselbe für `member_dues.cancel_reason`; Hand-Pause bleibt unverändert nach DJ-Insert (`paused_from = '2026-03-10'`, `pause_reason = 'Reise'`).
- [ ] **Step 3: `npm run db:test` ausführen.** Erwartet: FAIL bei „an additional membership pauses nothing“.
- [ ] **Step 4: Migration schreiben.** Reihenfolge: (a) `update public.memberships m set pause_reason = coalesce(m.pause_reason, (select t.name from public.memberships z join public.membership_types t on t.id = z.type_id where z.id = m.paused_by)), paused_by = null where m.paused_by is not null` – die Pause bleibt als Hand-Pause stehen; (b) `drop trigger` beider Sync-Trigger; (c) `drop function` der drei Funktionen; (d) `alter table public.memberships drop column paused_by`; (e) `alter table public.member_dues drop column cancel_reason`. Der Spaltenname `paused_by` steht danach in keiner Funktion mehr (`activate_membership` und `member_door_rows` nutzen ihn nicht: mit `select pg_get_functiondef` je prüfen).
- [ ] **Step 5: Migration anwenden – erst nach Ja des Nutzers:** `npm run db:push`, dann `npm run db:types`, `npm run db:test`. Erwartet: „all checks passed“. Danach MCP `get_advisors` (security + performance) ohne neue Befunde.
- [ ] **Step 6: Commit** `git add supabase/migrations supabase/tests src/lib/supabase/types.ts && git commit -m "Members: drop the automatic pause by additional memberships (DB)"`

---

### Task 2: Reine Beitragslogik ohne Pause-Automatik

**Files:**
- Modify: `src/members/dues.ts`, `src/members/members.test.mjs`

**Interfaces:**
- Consumes: Task 1 (Spalte entfällt).
- Produces: `type Pause = { paused_from?: string | null; paused_until?: string | null; fee_free_until?: string | null }`; `periodFee(feeCents, interval, p, m, prorate, by?)` ohne Tagesrechnung für Pausen; `firstPayment(t, startsOn)` und `activationDues(t, startsOn)` ohne `pause`-Parameter; `duesAfterPause` existiert nicht mehr.

- [ ] **Step 1: Tests umbauen.** In `members.test.mjs` die Tests `periodFee: pause by an additional membership counts by day`, alle `duesAfterPause: …` und `activationDues: paused from the start = entry fee only` löschen (und `duesAfterPause` aus dem Import). Neu schreiben: `periodFee: a hand pause inside a period does not change the fee` (`m = { starts_on:"2026-01-01", ends_on:null, paused_from:"2026-02-10", paused_until:"2026-02-20" }`, `assert.equal(periodFee(9000,"quarter",{start:"2026-01-01",end:"2026-03-31"},m,false), 9000)`); `billable: a pause over the whole period skips it` (Pause 2026-01-01 bis 2026-03-31 → `billable(m, Q1) === false`); `billable: fee_free_until covering the period skips it` (`fee_free_until:"2026-06-30"` → Q2 `false`, Q3 `true`); `activationDues: a paying type costs entry plus first fee` (Typ 9000/quarter, Eintritt 2000, Start `2026-02-10`, ohne Proration → beide Zeilen).
- [ ] **Step 2: `node --test src/members/members.test.mjs` ausführen.** Erwartet: FAIL (Import `duesAfterPause` fehlt nicht mehr, aber `periodFee` rechnet Tage).
- [ ] **Step 3: `dues.ts` anpassen.** `paused_by` aus `Pause` und dem Kommentar entfernen; in `periodFee` den Block `pausedBy` löschen; `duesAfterPause` samt Doc-Kommentar löschen; den Parameter `pause?: Pause` aus `firstPayment` und `activationDues` entfernen (`{ starts_on: startsOn, ends_on: null }`).
- [ ] **Step 4: Tests laufen lassen** (`npm test`). Erwartet: PASS. Aufrufer von `firstPayment` mit drittem Argument per `grep -rn "firstPayment(" src` prüfen.
- [ ] **Step 5: Commit** `"Members: dues logic without the automatic pause"`

---

### Task 3: Server, API, Automationen, Zahlungen ohne Repricing

**Files:**
- Modify: `src/members/server.ts`, `src/app/(app)/members/actions.ts`, `src/api/v1/members.ts`, `src/automations/server.ts`, `src/payments/fulfilment.ts`, `src/members/door-activate.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces: `typeChange(db, orgId, id, next: { additional?: boolean }): Promise<Fail | Record<string, never>>`; es gibt `applyPauseToDues`, `repriceLogged`, `resyncType` nicht mehr.

- [ ] **Step 1: Failing check.** `npx tsc --noEmit` nach dem Löschen der drei Funktionen in `server.ts` listet jede Stelle, die noch aufruft. Das ist der Test.
- [ ] **Step 2: `server.ts`:** `applyPauseToDues`, `repriceLogged`, `resyncType` löschen; `createMembership`/`updateMembership`/`endMembership` geben ihr Ergebnis ohne Reprice zurück; `pauseMembership`/`resumeMembership` schreiben nur noch `paused_from/paused_until/pause_reason` (kein `paused_by`, kein Reprice); `typeChange` behält nur die `additional`-Sperre (Kommentar: „zwei normale Mitgliedschaften dürften sonst überlappen“); `generateDues` ohne `paused_by` im Select, die Existenzprüfung heißt `.eq("kind","fee")` ohne `.or(...)`; Import `duesAfterPause` entfernen.
- [ ] **Step 3: Aufrufer bereinigen:** `actions.ts` (Zeilen mit `applyPauseToDues`, `resync`), `api/v1/members.ts` (Beschreibung von `PATCH /membership-types/{id}` ohne „reprices“, `change.resync`-Zeile weg, `paused_by` aus `MEMBERSHIP_COLS` und dem Antwort-Schema, `additional`-Beschreibung: „Runs in addition to another membership: may overlap one and ranks first at the door“), `automations/server.ts` (`reprice()` und der Import `repriceLogged` weg, drei Aufrufe entfernen), `payments/fulfilment.ts` (Zeilen 30–31), `door-activate.ts` (`duesOf` ohne Pause-Argument: `activationDues(type, day)`; Aufruf `applyPauseToDues` nach dem Anlegen weg; `contactMemberships` gibt `add` nicht mehr zurück).
- [ ] **Step 4: `npx tsc --noEmit` und `npm test` ausführen.** Erwartet: ohne Fehler.
- [ ] **Step 5: Commit** `"Members: no repricing of dues after pauses, assignments or type changes"`

---

### Task 4: Oberflächen ohne Pause-Hinweise

**Files:**
- Delete: `src/members/pause-note.ts`
- Modify: `src/app/(app)/contacts/[id]/page.tsx`, `src/app/(app)/members/[id]/page.tsx`, `src/portal/sections/members.tsx`, `src/members/assign.ts`, `src/members/assign.test.mjs`, `src/app/(app)/scan/door-activate.tsx`, `src/api/v1/pos.ts`, `src/i18n/messages/de.json`, `src/i18n/messages/en.json`

**Interfaces:**
- Produces: `AssignPlan` `{ kind: "new"; starts_on: string; ends_on: string | null }` (ohne `pauses`); Hand-Pause bleibt sichtbar über `paused_from`/`paused_until`.

- [ ] **Step 1: Tests anpassen.** In `assign.test.mjs` die `pauses`-Erwartungen entfernen (`{ kind: "new", starts_on: today, ends_on: "2027-06-12" }`); die Tests `additional type while a paying one runs: new, the paying one pauses` und beide `pauseNote`-Tests löschen bzw. in „…: new, nothing else changes“ umbenennen. `node --test src/members/assign.test.mjs` muss FAIL zeigen, bis `assign.ts` angepasst ist.
- [ ] **Step 2: Code.** `assign.ts`: Feld `pauses` und die Berechnung (Zeile mit `live.filter(... paying ...)`) entfernen. `pause-note.ts` löschen und jeden Import. Kontakt-Seite, Mitglieder-Seite und Portal zeigen nur noch den Hinweis „Pausiert bis …“ aus `paused_from/paused_until` (vorhandene Keys `membership.pausedRange`/`pausedOpen`); `paidInPause` und die Links auf die pausierende Mitgliedschaft entfallen. `door-activate.tsx`: Zeile mit `p.pauses` löschen. `api/v1/pos.ts`: `pauses` aus dem Schema und dem Satz in der Beschreibung von `POST /pos/members/{contact_id}/assign` („A type that runs additionally pauses … re-billed day-exact“) entfernen.
- [ ] **Step 3: Texte.** In beiden Sprachdateien löschen: `membership.pauseBecause`, `pauseBecauseOpen`, `pausesOther`, `pausesOtherOpen`, `paidInPause`, `door.assign.pause`, `door.assign.pauseOpen`. `additionalHint` (de): „Darf neben einer anderen Mitgliedschaft laufen und zählt an der Tür zuerst.“; en gleichwertig.
- [ ] **Step 4: Prüfen.** `npm test`, `npx tsc --noEmit`, `npm run lint`. Erwartet: PASS. Dann in der Dev-Umgebung (Domes) die Seiten Kontakt, Mitglied und Einlass-Karte bei 375, 768 und 1280 px öffnen: keine Pause-Zeile für eine Person ohne Hand-Pause, „Pausiert bis …“ bei einer mit Hand-Pause.
- [ ] **Step 5: Commit** `"Members: remove pause notes and the pause preview for additional memberships"`

---

### Task 5: Dokumentation und Automation D

**Files:**
- Modify: `AGENTS.md` (Abschnitte „Members“ und „Door → Kontakte“)
- Modify: Issue #16 (Kommentar), Issue #78 (Kommentar mit dem Ergebnis)

**Interfaces:**
- Consumes: Tasks 1–4 in `main` und auf Produktion.
- Produces: Automation D in Domes (aktiv für den Test, danach nach Absprache) und inaktiv in Coppi.

- [ ] **Step 1: `AGENTS.md`.** Satz zu `additional` ändern: „may run next to another membership and ranks first at the door; it pauses nothing – fee relief is an automation setting `fee_free_until`“. Verweise auf `paused_by`, `applyPauseToDues`, `duesAfterPause`, `cancel_reason`, `pause-note.ts` streichen.
- [ ] **Step 2: Domes prüfen.** Automation D (`e75fe7a3-75d4-49bb-b7dd-32adab9a5788`) aktivieren. Test A: Kontakt mit Full, DJ-6M anlegen → Full hat `fee_free_until = Quartalsende + 2 Quartale`, **`paused_from` bleibt leer**. Test B: zweite DJ-Mitgliedschaft (Verlängerung) → `fee_free_until` sinkt nie (`max`). Test C: Kontakt ohne Full → Lauf endet bei „gefunden: nein“. Danach D wieder aus.
- [ ] **Step 3: Coppi.** Erst wenn Coppi die Formel bestätigt hat (2 Quartale ab „bezahlt bis“ oder 6 Monate ab DJ-Start): Automation D mit den Coppi-Typ-IDs **inaktiv** anlegen (`workflows_create`, MCP `roots-coppi`), in #16 als Punkt D beschreiben. Aktivieren macht Daniel.
- [ ] **Step 4: Kommentar in #78** mit Ergebnis und den ungetesteten Edge Cases (Full während DJ, DJ gelöscht/gekürzt: wirkt ab dem nächsten Zahlungslauf bzw. von Hand).
- [ ] **Step 5: Commit** `"Docs: additional memberships pause nothing, fee relief is an automation"`

---

## Self-Review

- **Spec-Abdeckung:** Entfernen laut #78 (Trigger/`paused_by` → Task 1; `applyPauseToDues`/`duesAfterPause`/`reprice` → Tasks 2–3; `cancel_reason` → Tasks 1–3; `pause-note.ts` → Task 4). Behalten laut #78 (`assign_roles`, `self_service`, `term_months`, `additional`, Tür-Liste, Rangfolge) wird nicht angefasst. Automation D → Task 5. Entscheidung „Edge Cases ab dem nächsten Zahlungslauf“ → Global Constraints und Review Focus.
- **Typ-Konsistenz:** `Pause` (Task 2) wird in Task 3 von `generateDues` und `billable` genutzt; `AssignPlan` ohne `pauses` (Task 4) passt zu `contactMemberships` ohne `add` (Task 3). `typeChange` hat in Task 3 und in den zwei Aufrufern dieselbe Form.
- **Offen:** Die genaue Zeilenlage in `isolation.sql` und den Seiten stammt vom Stand `origin/main` (1c424c7). Der Ausführende sucht per `grep` nach den genannten Namen.
