# Mitgliedsarten: Vergabe, Laufzeit und zusätzliche Mitgliedschaften – Design

Stand 13.12.2026. Ersetzt den „DJ-Gig“ aus PR #75. Gehört zu #16 (Automation D) und #15 (Konfiguration Coppi).

## Absicht und Grund

Coppi gibt DJs nach einem Auftritt für 6 Monate alle Rechte eines Mitglieds, ohne Beitrag. PR #75 hat das als Coppi-spezifischen Button „DJ-Gig“ mit Sonderregeln gebaut (`src/members/gig.ts`). Das ist zu umständlich, und es bringt Coppi-Logik in das System.

Das Ziel: DJ ist eine normale Mitgliedsart. Vier allgemeine Einstellungen an der Mitgliedsart machen DJ, Ehrenmitglied, Trial und Full möglich, ohne Wörter wie „Gig“ im Code.

## Ziele

1. Eine Mitgliedsart sagt, **welche Rollen** sie vergeben dürfen.
2. Eine Mitgliedsart sagt, ob **Kunden** sie selbst wählen dürfen (Formulare, Mitgliederbereich).
3. Eine Mitgliedsart hat eine frei wählbare **Laufzeit** in Monaten.
4. Eine Mitgliedsart kann **zusätzlich** zu einer anderen Mitgliedschaft laufen. Solange sie läuft, pausieren die zahlenden Mitgliedschaften der Person. Danach laufen diese weiter.
5. Der Einlass setzt eine Mitgliedsart mit einem Tipp aus einer Liste auf der Karte der Person.
6. Am Kontakt sind alle Mitgliedschaften und jede Pause mit Grund und Datum sichtbar.

## Nicht-Ziele

- Eine Laufzeit in Tagen oder Wochen. Die Laufzeit zählt in ganzen Monaten.
- Erstattung von schon bezahlten Beiträgen. roots bewegt kein Geld (`AGENTS.md`).
- Mehrere normale Mitgliedschaften gleichzeitig. Nur eine Mitgliedsart mit „Läuft zusätzlich“ darf sich mit einer anderen überschneiden.
- Automation E aus #16 (Mail, wenn DJ endet). Das bleibt eine Automation.

## Anti-Ziele (das wäre ein Fehler, auch wenn es technisch funktioniert)

- roots bucht bei einem pausierten Mitglied einen Beitrag ab.
- Eine Person gibt sich über ein Formular, den Mitgliederbereich oder die API eine Mitgliedsart, die sie nicht wählen darf.
- Eine Trial-Person verliert durch DJ ihre Probebesuche.
- Begriffe wie „Gig“ oder „DJ“ im Code oder in den Texten von roots.

## Vorgaben aus dem Gespräch

| Vorgabe | Entscheidung |
|---|---|
| Wer setzt DJ | Nur der Einlass und Admins. Kunden nie. |
| Rechte von DJ | Alle Rechte einer vollen Mitgliedschaft (Einlass, Tickets nur für Mitglieder, Mitgliederbereich). |
| Trial + DJ | Trial läuft weiter. Die Trial-Besuche verfallen nicht. |
| Full + DJ | Full pausiert ab dem Tag, an dem DJ startet, bis zum letzten Tag von DJ. Danach läuft Full mit dem alten SEPA-Mandat weiter. |
| Geld ab dem Start von DJ | roots rechnet ab diesem Tag keinen Beitrag für Full ab. |
| Laufzeit | Frei wählbar an der Mitgliedsart. Eine Änderung gilt nur für neue Mitgliedschaften. |
| Ehrenmitglied | Nur Admins setzen es. „Läuft zusätzlich“ entscheidet die Org selbst. |
| Allgemein | Keine Coppi-Logik im System. Coppi ist nur Konfiguration. |

## Wege (Approaches)

Die Pause einer zahlenden Mitgliedschaft während einer zusätzlichen Mitgliedschaft:

- **A – gespeicherte Pause, die die DB synchron hält (gewählt).** Die zusätzliche Mitgliedschaft setzt an jeder zahlenden Mitgliedschaft der Person `paused_from` / `paused_until` und merkt sich den Grund. Ein DB-Trigger passt die Pause an, wenn die zusätzliche Mitgliedschaft sich ändert. Vorteil: Jede Stelle, die die Pause liest, funktioniert ohne neue Abfrage (SEPA-Lauf `collectible()`, Beiträge `billable()` / `periodFee()`, Mitgliederbereich, Einlass, Anzeige „pausiert“). Nur die Rechnung für angebrochene Perioden ändert sich (siehe 5). Nachteil: Ein Trigger muss zwei Datensätze synchron halten.
- **B – Pause wird live berechnet (verworfen).** Jede Stelle prüft „läuft gerade eine zusätzliche Mitgliedschaft?“. Eine vergessene Stelle bucht Geld ab. Zu riskant bei Geld.

Die Vergabe-Sperre:

- **Rollen-Liste an der Mitgliedsart (gewählt).** Allgemein, funktioniert für DJ, Ehrenmitglied und jede künftige Art.
- **Nur Mitgliedsarten mit Preis > 0 in Formularen (verworfen).** Trial kostet 0 € und muss wählbar bleiben. Der Preis sagt nicht, *wer* vergeben darf, und der Filter schützt die API nicht.
- **Mitgliedsart inaktiv setzen (verworfen).** „Inaktiv“ bedeutet „wird nicht mehr vergeben“ und blendet die Art auch am Einlass aus.
- **Eigene „Gig-Art“ (verworfen).** Coppi-spezifisch. Die Rollen-Liste und „Läuft zusätzlich“ decken das allgemein ab.

## Design

### 1. Neue Felder an `membership_types`

| Spalte | Typ | Standard | Bedeutung |
|---|---|---|---|
| `assign_roles` | `uuid[]` | `null` | Rollen, die diese Art vergeben dürfen. `null` = wie heute (siehe 2). Die Inhaber-Rolle darf immer. |
| `self_service` | `boolean` | `true` | Kunden dürfen die Art in Formularen und im Mitgliederbereich wählen. |
| `term_months` | `smallint` (1–120) | `null` | Laufzeit. `null` = unbefristet. Eine neue Mitgliedschaft bekommt `ends_on` = Start + Laufzeit − 1 Tag. |
| `additional` | `boolean` | `false` | „Läuft zusätzlich“: darf neben einer anderen Mitgliedschaft laufen und pausiert die zahlenden. |

Die Standardwerte erhalten das heutige Verhalten jeder bestehenden Art.

Die Migration:
- kopiert `gig_months` nach `term_months` und setzt für die Gig-Art `additional = true` und `self_service = false`;
- löscht `gig_months` und den Index `membership_types_one_gig_type`;
- prüft, dass jede Rolle in `assign_roles` zur gleichen Org gehört (Trigger, wie `memberships_same_org()`).

`assign_roles` speichert Rollen-IDs. Wenn eine Rolle gelöscht wird, entfernt ein Trigger ihre ID aus allen Listen.

### 2. Wer eine Mitgliedschaft anlegen darf

Neue DB-Funktion `can_assign_type(p_type uuid) returns boolean` (security definer). Sie gilt für das Anlegen einer Mitgliedschaft und für das Ändern von `type_id`:

- Plattform-Admin oder Inhaber-Rolle: ja.
- `assign_roles` ist `null`: wie heute. Im Backoffice braucht die Person `members.manage`. Am Einlass reicht `tickets.scan` (heutige Aktivierung an der Tür).
- `assign_roles` ist gesetzt: Die Rolle der Person steht in der Liste.
- API-Key: Der Key braucht `members.manage`, und die Rolle seines Erstellers steht in der Liste. Ein Key hat sonst keine Rolle; er läuft mit den Rechten seines Erstellers.
- Öffentliche Wege (Formular, Mitgliederbereich, Service-Rolle für Kunden): nur `self_service = true`.
- Automationen (Entscheidung Claude): keine Prüfung. Das Team baut Workflows, und `automations.manage` ist ein Admin-Recht. Kunden können darüber nichts wählen.

Der Server prüft die Regel. Die DB prüft sie zusätzlich in einem Trigger auf `memberships`. Für Schreibzugriffe der Service-Rolle (Formular, Mitgliederbereich, Einlass) prüft der Server, weil die Service-Rolle keine Person hat.

Folgen für die Oberfläche:
- Formulare (`public_form()`, Formular-Einstellungen `forms/[id]/page.tsx`) und der Mitgliederbereich zeigen nur Arten mit `self_service = true`.
- Im Backoffice zeigt die Auswahl der Mitgliedsart nur Arten, die die eigene Rolle vergeben darf.

### 3. Überschneidung

Der Trigger `memberships_no_overlap` erlaubt eine Überschneidung, wenn **eine** der zwei Mitgliedschaften eine Art mit `additional = true` hat. Zwei zusätzliche Mitgliedschaften gleichzeitig: nicht erlaubt (Fehler `membership_overlap`). Zwei normale gleichzeitig: weiter nicht erlaubt.

### 4. Pause der zahlenden Mitgliedschaften (Weg A)

Eine Mitgliedschaft ist **zahlend**, wenn ihr Beitrag (eigener `fee_cents`, sonst der Art) > 0 ist und ihr Rhythmus (eigener `fee_interval`, sonst der Art) nicht `none` ist.

Neue Spalte `memberships.paused_by uuid references memberships` (die zusätzliche Mitgliedschaft, die die Pause setzt). Ein DB-Trigger auf `memberships` (nach insert/update/soft delete einer zusätzlichen Mitgliedschaft):

- Für jede zahlende Mitgliedschaft derselben Person, die den Zeitraum überschneidet: `paused_from` = Start der zusätzlichen, `paused_until` = Ende der zusätzlichen, `paused_by` = ihre ID.
- Die zusätzliche wird verlängert oder gekürzt: `paused_until` folgt.
- Die zusätzliche wird gelöscht: Die Pause mit diesem `paused_by` wird entfernt.
- Eine Pause, die eine Person von Hand gesetzt hat (`paused_by` ist `null`), ändert der Trigger nicht. Wenn schon eine Hand-Pause läuft, gewinnt der längere Zeitraum; der Builder entscheidet die genaue Regel und schreibt sie in einen Test.

- **Zahlende Mitgliedschaft entsteht, während eine zusätzliche läuft** (Entscheidung Verein): Sie startet sofort und ist bis zum Ende der zusätzlichen pausiert. Der Trigger läuft darum auch beim Anlegen einer zahlenden Mitgliedschaft. Der erste Beitrag fällt erst für die Zeit nach der Pause an. Am Einlass kostet die Aktivierung dann nur die Aufnahmegebühr (falls vorhanden); `activationDues()` / `firstPayment()` beachten die Pause, und die Vorschau zeigt „pausiert bis …“.

Eine kostenlose Mitgliedschaft (Trial) wird nicht pausiert. Sie läuft unverändert weiter. Eine Laufzeit einer kostenlosen Mitgliedschaft verschiebt sich durch eine zusätzliche nicht (Entscheidung Verein: Trial hat in Coppi keine Laufzeit, nur das Besuchslimit).

### 5. Offene Beiträge beim Start der Pause

Beiträge sind Geld: nie löschen, nur den Status ändern.

- Ein **offener** Beitrag für eine Periode, die ganz in der Pause liegt: Status `cancelled`.
- Ein **offener** Beitrag für die Periode, in der die Pause beginnt: Status `cancelled`, und ein neuer offener Beitrag für den Anteil bis zum Vortag der Pause (tagesgenau, `periodFee()` mit `prorate_by = 'days'`). Ist der Anteil 0, entsteht kein neuer Beitrag.
- Ein **bezahlter** Beitrag bleibt bezahlt. roots erstattet nichts. Die Mitgliedschaft zeigt den Hinweis „Bezahlt bis … – Erstattung über die Bank“.
- Ein Beitrag in einem SEPA-Lauf, der noch nicht als eingezogen markiert ist: bleibt, und der Hinweis erscheint. Der Kassenwart entscheidet.

**Ende der Pause (Entscheidung Claude):** symmetrisch zum Start. Die Periode, in der die Pause endet, kostet tagesgenau nur die Tage nach der Pause. Heute rechnet `billable()` eine teilweise pausierte Periode voll ab, und `periodFee()` rechnet nur mit `prorate` und nur in Monaten. Darum: Eine Pause mit `paused_by` rechnet in `periodFee()` immer tagesgenau, unabhängig von `prorate` der Art. Eine Hand-Pause bleibt wie heute.

**Wann die Regel läuft (Entscheidung Claude):** bei jeder Änderung des Zeitraums einer zusätzlichen Mitgliedschaft: anlegen, verlängern (auch der Tipp am Einlass), kürzen, löschen.
- Verlängern: Offene Beiträge, die jetzt in der Pause liegen, werden wie oben storniert.
- Kürzen oder löschen: Für Perioden, die jetzt wieder zahlend sind, legt der normale Beitragslauf neue offene Beiträge an. Der eindeutige Index `member_dues_period` zählt dafür nur Beiträge mit Status ≠ `cancelled`.

Die Regel ist rein (`src/members/dues.ts` oder eine neue reine Datei) und getestet. Der Server führt sie aus.

### 6. Welche Mitgliedschaft „gilt“

Stellen, die heute genau eine Mitgliedschaft wählen, nehmen in dieser Reihenfolge:
1. eine laufende Mitgliedschaft mit `additional = true`;
2. sonst eine laufende, nicht pausierte;
3. sonst wie heute (neueste).

Betroffene Stellen:
- `member_door_rows()` (Einlass, „distinct on … starts_on desc“)
- `src/portal/sections/members.tsx` und `src/app/s/[site]/portal/actions.ts` (Mitgliederbereich)
- `src/payments/label.ts` (Zahlungsbezeichnung)
- `src/automations/server.ts` (`context()`, „current membership“)

Tickets nur für Mitglieder und `billing_usage()` prüfen „irgendeine aktive Mitgliedschaft“ bzw. zählen Kontakte (`count(distinct contact_id)`). Sie brauchen keine Änderung.

### 7. Besuchslimit (Trial)

Heute zählt der Einlass jeden Check-in ab dem Start der gültigen Mitgliedschaft. Neu: Für eine Mitgliedschaft mit Besuchslimit zählt ein Check-in nicht, wenn an diesem Tag eine zusätzliche Mitgliedschaft der Person lief. So verfallen die Trial-Besuche nicht.

### 8. Einlass

Die Karte der Person zeigt eine Liste **„Mitgliedschaft setzen“** mit jeder aktiven Art, die die eigene Rolle vergeben darf (Regel aus 2). Pro Art eine Zeile mit Vorschau, was passiert:

- **Neu:** „DJ bis 12.06.2027“.
- **Verlängern:** Die Person hat diese Art schon, und die Art hat eine Laufzeit: neues Ende = max(Ende, heute) + Laufzeit. „DJ verlängert bis …“.
- **Mit Pause:** „Full pausiert bis …“, wenn eine zahlende Mitgliedschaft läuft.
- **Nicht möglich:** eine normale Art, während schon eine normale Mitgliedschaft läuft (heutige Regel).

Ein Tipp fragt zuerst (`data-confirm`, die Frage nennt die Folge), dann:
- Art kostet Geld: Zahlung wie heute (`startActivation()` → Bestellung → `activate_membership()`).
- Art kostet nichts: Mitgliedschaft direkt anlegen oder verlängern, über denselben Weg (0-€-Bestellung, die `collect()` sofort bezahlt), damit es einen Weg zu einer Mitgliedschaft gibt.

Pro Event und Mitgliedschaft wirkt ein Tipp nur einmal (`memberships.meta.door_event`, wie heute `gig_event`). Ein zweiter Tipp am gleichen Abend ändert nichts.

Die heutige Liste „Mitgliedschaft hinzufügen“ und der Button „DJ-Gig“ gehen in diese eine Liste über.

API: `GET /pos/members/{contact_id}/types` (Liste mit Vorschau) und `POST /pos/members/{contact_id}/assign` (`type_id`). Die Endpunkte `…/gig` fallen weg. MCP bekommt sie automatisch; neuer Pfad in `DANGER` (`src/mcp/names.ts`), weil er Beiträge stornieren kann.

### 9. Am Kontakt sichtbar

- Die Kontaktseite zeigt **alle** laufenden und künftigen Mitgliedschaften, nicht nur eine.
- Eine pausierte Mitgliedschaft zeigt im Header (`badge`/`meta`): „Pausiert bis 12.06.2027 – wegen DJ“, mit Link auf die zusätzliche Mitgliedschaft.
- Die zusätzliche Mitgliedschaft zeigt: „Pausiert Full #123 bis …“.
- Die Mitgliederliste zeigt eine Person mit zwei Mitgliedschaften in zwei Zeilen (eine pro Mitgliedschaft, wie heute pro Mitgliedschaft).
- Die Einlass-Karte zeigt beide Mitgliedschaften in der Kurz-Historie (`doorHistory()`), das ist schon so.

### 10. Einstellungen der Mitgliedsart (Mitglieder → Einstellungen)

In der Form der Mitgliedsart, Abschnitt „Vergabe“:
- „Vergeben dürfen“: `<MultiSelect>` mit den Rollen der Org. Leer = wie heute.
- „Kunden dürfen wählen“: Checkbox.
- „Laufzeit (Monate)“: `<TypedInput kind="number">`, leer = unbefristet.
- „Läuft zusätzlich“: Checkbox, Hinweis: „Darf neben einer anderen Mitgliedschaft laufen. Zahlende Mitgliedschaften pausieren so lange und laufen danach weiter.“

API `/members/types` bekommt die vier Felder.

### 11. Was mit PR #75 passiert

- `src/members/gig.ts`, `gig.test.mjs`, `gigPreview()` / `bookGig()`, die Texte `door.gig.*`, `gigMonths*`: entfernen.
- Bestehende Daten: `fee_free_until`, das ein Gig gesetzt hat, bleibt gültig (die Abrechnung beachtet es weiter). `meta.gig_event` wird zu `meta.door_event` (Migration).
- Mitglieder, die ein Gig beitragsfrei gemacht hat, bekommen keine DJ-Mitgliedschaft und keine Anzeige „Pausiert wegen DJ“ (Entscheidung Claude). Ihr `fee_free_until` bleibt gültig. Wer das ändern will, legt DJ von Hand an.
- Eine Trial-Mitgliedschaft, die ein Gig beendet hat (`ends_on` = Vortag des Gigs), bleibt beendet. Die Migration ändert keine Vergangenheit.

## Coppi als Konfiguration

| Art | Vergeben dürfen | Kunden wählen | Laufzeit | Läuft zusätzlich |
|---|---|---|---|---|
| Trial | leer (wie heute) | ja | leer (nur Besuchslimit) | nein |
| Full | leer | ja | leer | nein |
| DJ | Einlass, Admin | nein | 6 | ja |
| Ehrenmitglied | Admin | nein | leer | Wahl der Org |

## Was dem Builder bleibt

- Die genaue Regel, wenn eine Hand-Pause und eine automatische Pause zusammentreffen (mit Test).
- Wie die Einlass-Liste auf 375 px aussieht (`docs/design/app.md`, `mobile.md`).
- Die Texte (de + en), Fehlercodes (`errors.<code>`), Labels in `activity.tables`.
- `npm run db:types`, `npm run db:test` (Isolation, plus Tests für `can_assign_type` und den Overlap), `get_advisors`.
- Tests: Pause-Regel, Beitrags-Regel (5), Auswahl der gültigen Mitgliedschaft (6), Besuchszählung (7), Vorschau am Einlass (8).

## Ausblick: immer mehrere Mitgliedschaften

Vielleicht darf später jeder Kontakt immer mehrere Mitgliedschaften gleichzeitig haben. Dann ändert sich wenig:

- Der Trigger `memberships_no_overlap` fällt weg.
- „Läuft zusätzlich“ (`additional`) heißt dann „Pausiert zahlende Mitgliedschaften“. Die Pause-Logik (4, 5) bleibt gleich.
- Der Einlass-Fall „Nicht möglich“ und die Sperre in `startActivation()` fallen weg.
- §6 braucht eine feste Rangfolge, auch für zwei zahlende Mitgliedschaften gleichzeitig.

Darum baut dieser Plan die Pause-Logik unabhängig vom Overlap-Trigger.
