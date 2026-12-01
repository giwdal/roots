# Pre-Trial als Kontakt-Tag, Aktivierung an der Tür – Design

Stand 01.12.2026. Gehört zu #15 (Konfiguration Coppi) und #18 (Probe-Mitgliedschaft an der Tür aktivieren).

## Absicht und Grund

Eine Person registriert sich mit Name und E-Mail und zahlt nichts. Sie ist dann „Pre-Trial“. Beim ersten Besuch zahlt sie an der Tür den Trial-Preis. Ab dann ist sie Trial-Mitglied mit 4 Probebesuchen.

Heute ist Pre-Trial eine eigene Mitgliedsart. Eine Pre-Trial-Mitgliedschaft ist aber eine aktive Mitgliedschaft. Darum passiert heute schon vor der Zahlung Folgendes:

- Die Person kann Tickets nur für Mitglieder kaufen. `buyAsMember()` prüft nur `isActiveMember()`, nicht die Mitgliedsart (`src/app/s/[site]/portal/actions.ts:128`).
- Die Person bekommt eine Mitgliedsnummer.
- Die Person zählt als aktives Mitglied in der roots-Abrechnung (`billing_usage()`).

Pre-Trial bedeutet „registriert, aber noch kein Mitglied“. Darum wird Pre-Trial ein Tag am Kontakt. Die Mitgliedschaft entsteht erst, wenn die Person bezahlt hat.

## Ziele

1. Die Registrierung legt nur einen Kontakt mit einem Tag an. Es entsteht keine Mitgliedschaft.
2. An der Tür findet das Team Kontakte mit diesem Tag.
3. Ein Schritt an der Tür: Trial-Preis kassieren (bar, QR, Terminal), Trial-Mitgliedschaft ab heute anlegen, Tag entfernen, Person einlassen.
4. Der Einlass bei der Aktivierung zählt als Besuch 1, wenn der Event-Typ für die Mitgliedsart zählt.
5. Eine Person kann nur einmal in eine Mitgliedsart aktiviert werden (Entscheidung Dominik, 01.12.2026: „nur einmal Trial“).
6. Alles ist generisch: Kein „Coppi“, „Trial“ oder „Probe“ im Code.

## Nicht-Ziele

- Personen ohne Registrierung („Walk-in“) an der Tür neu anlegen. Diese Personen registrieren sich vorher über das Formular, z. B. per QR-Code am Handy.
- Aktivierung offline. Die Aktivierung braucht eine Verbindung.
- Mitgliederpreise pro Mitgliedsart bei Tickets. Das ist ein eigenes Thema.
- Aufräumen alter Pre-Trial-Kontakte. Das ist eine Automation in #16 („Tag älter als X“).

## Anti-Ziele (das wäre ein Fehler, auch wenn es technisch läuft)

- Eine Mitgliedschaft existiert, aber die Zahlung ist nicht erfolgt (abgebrochen, Terminal abgelehnt).
- Das Tür-Team (nur `tickets.scan`) sieht über die Suche alle Kontakte der Org.
- Doppelt kassiert, weil das Gerät die Anfrage zweimal schickt.

## Wege (gewählt: A)

| Weg | Inhalt | Abwägung |
|---|---|---|
| **A – Kontakt-Tag (gewählt)** | Registrierung = Kontakt + Tag. Tür aktiviert in einem Schritt. | Pre-Trial ist kein Mitglied: keine Mitgliederpreise, keine Nummer, keine Kosten. Braucht Code an der Tür, den #18 sowieso braucht. |
| B – Mitgliedsart + Schalter „zählt als Mitglied“ | Pre-Trial bleibt Mitgliedsart. | Der Schalter muss an vielen Stellen wirken (Tickets, Abrechnung, Nummern, SEPA, Portal). Jede neue Stelle kann ihn vergessen. |
| C – Eine Trial-Mitgliedschaft + Feld „bezahlt“ | Mitgliedschaft ab Registrierung. | Gleiche Probleme wie B. Die Tür muss zusätzlich das Feld prüfen. |

Entscheidung Dominik, 01.12.2026: A, so wie in #15 geplant.

## Design

### Daten

- Neue Spalte `membership_types.door_tag text` (null = keine Aktivierung an der Tür). Bedeutung: „Kontakte mit diesem Tag kann die Tür in diese Mitgliedsart aktivieren.“
- Der Preis kommt aus der Mitgliedsart über `firstPayment()` (`src/members/dues.ts`): Eintrittsgebühr + erster Beitrag. Für Coppi ist das bei „Trial“ die Eintrittsgebühr (`entry_fee`). Preis 0 = Aktivierung ohne Zahlung.
- Mehrere Mitgliedsarten mit demselben Tag sind erlaubt. Die Tür zeigt dann eine Auswahl.

### Tür

- Die Suche im Tab „Mitglieder“ (`member_door_search`) findet zusätzlich Kontakte, die einen `door_tag` einer aktiven Mitgliedsart haben und keine aktive Mitgliedschaft haben. Nur diese Kontakte, keine anderen.
- Der Treffer zeigt „Aktivieren: <Mitgliedsart> · <Preis>“.
- **Nur einmal:** Hatte der Kontakt schon eine Mitgliedschaft dieser Art (auch eine beendete), zeigt die Tür „<Mitgliedsart> schon genutzt“ und bietet keine Aktivierung an. Die Datenbankfunktion prüft das noch einmal, nicht nur die Oberfläche. Mitgliedschaften im Papierkorb zählen nicht (Fehleinträge).
- Ausnahme: Eine Person mit `members.manage` kann im Backoffice wie heute eine Mitgliedschaft dieser Art von Hand anlegen. Die Regeln aus N7 für eine „Ausnahme-Trial“ (Grund, eigener Preis) sind nicht Teil dieses Designs.
- Aktivieren führt durch die vorhandene Zahlung an der Tür (`collect()` in `src/payments/pos.ts`: bar, QR, Terminal), mit den Zahlarten aus den Tür-Einstellungen des Events. Bar geht in das Kassenbuch des Events, wie beim Verkauf an der Tür.
- Nach der Zahlung: Einlass in das Event (Check-in wie heute im Tab „Mitglieder“).

### Zahlung und Fulfilment

- Zuerst entsteht eine Bestellung (`pay_orders`, Quelle `members`) mit Kontakt und Mitgliedsart in den Metadaten. Noch keine Mitgliedschaft.
- Erst `onPaid` legt die Mitgliedschaft an (Start = Tag der Zahlung), bucht die Beiträge aus `firstPayment()` als bezahlt und entfernt den Tag vom Kontakt. `onPaid` ist idempotent: eine zweite Ausführung legt nichts doppelt an.
- Abbruch (`cancelCollect`) oder abgelehnte Zahlung: keine Mitgliedschaft, der Tag bleibt.
- Preis 0: eine Bestellung über 0 €, die `collect()` sofort als bezahlt markiert. So gibt es nur einen Weg zur Mitgliedschaft (`onPaid`).

### Rechte

- Aktivieren an der Tür: `tickets.scan` (wie Verkauf an der Tür). Die Prüfung erfolgt im Server und in der Datenbankfunktion.
- `door_tag` einstellen: wie die anderen Felder der Mitgliedsart.

### API, MCP, Sprout

- Key-API: `door_tag` an `/membership-types` lesen und schreiben.
- Key-API: Aktivierung als Endpunkt unter `/pos/…` (Recht `tickets.scan`), mit klarer `summary` und `description`. Weil Geld fließt, kommt der Pfad in `DANGER` (`src/mcp/names.ts`).
- MCP und Sprout bekommen den Endpunkt automatisch.

### Einrichtung in Coppi (nur Konfiguration, nach dem Deploy)

1. Formular „Registrierung“ mit Zweck „Kontakt“ anlegen. In den Formular-Einstellungen den Tag „Pre-Trial“ setzen.
2. Mitgliedsart „Trial“: `door_tag` = „Pre-Trial“, Eintrittsgebühr = Trial-Preis.
3. Mitgliedsart „Pre-Trial“ deaktivieren. Heute hat sie keine Mitgliedschaften (geprüft am 01.12.2026).
4. Nicht in Coppi testen, nur in Domes.

## Entscheidungen des Builders (Claude, zum Prüfen)

- Spalte an der Mitgliedsart statt Einstellung am Event: Die Regel „wer wird was“ gehört zur Mitgliedsart, wie das Besuchslimit.
- Preis über `firstPayment()` statt eines neuen Preisfelds: Formular und Tür rechnen dann gleich.
- Mitgliedschaft erst nach der Zahlung (`onPaid`): verhindert das Anti-Ziel „Mitglied ohne Zahlung“.
- Recht `tickets.scan` statt eines neuen Rechts `members.door`: Das Tür-Team hat es schon. Ein eigenes Recht kann mit #30 (Boxoffice-Rechte) kommen.
- „Nur einmal“ gilt pro Mitgliedsart mit `door_tag` und immer (kein eigener Schalter): Eine Aktivierung an der Tür ist ein Einstieg, kein Verlängern. Mitgliedschaften im Papierkorb zählen nicht.

## Offen für den Builder

- Name und Pfad des API-Endpunkts.
- Ob die Fulfilment-Logik in den Handler `members` kommt (Metadaten unterscheiden) oder in einen neuen Handler.
- Texte (`de.json`, `en.json`) und Tests (`isolation.sql`, pure Tests für die Auswahl der Mitgliedsart).
