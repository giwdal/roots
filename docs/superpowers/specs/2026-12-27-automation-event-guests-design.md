# Automationen: alle Gäste eines Events erreichen – Design

Stand 27.12.2026. Gehört zu #16 (Automation H: Event abgesagt → Mail an Gäste).

## Absicht

Sagt eine Org ein veröffentlichtes Event ab, bekommt jeder Gast mit E-Mail-Adresse auf jeder Gästeliste dieses Events eine Mail. H bleibt eine normale Automation, die die Org selbst ändert.

## Ansätze

1. **Engine erweitern (gewählt):** Suchschritte filtern auch über die Verknüpfung eines verknüpften Objekts (`guest.guest_list.event_id`). Allgemein nutzbar, keine Migration.
2. Feste Absage-Mail im Event-Modul: erreicht auch Ticketkäufer, ist aber keine Automation und mehr Code.
3. Spalte `event_id` am Gast: einfacher Filter, aber Migration und doppelte Daten.

## Änderungen

- **Relation:** `searchFields()` bietet `<Objekt>.<Verknüpfung>` an. `dataStep()` lädt das verknüpfte Objekt mit. „Ist gleich“ auf eine ID filtert in der Datenbank, denn die API liefert höchstens 1000 Zeilen pro Abfrage. Datensätze, deren verknüpftes Objekt im Papierkorb liegt, zählen bei diesem Filter nicht.
- **Grenze:** `for_each` startet bis zu 1000 Läufe (vorher 200), Standard bleibt 50.
- **Datum:** Texte an Menschen (direkte Mail, Telegram, Team-Hinweis, Vorschau) zeigen Datumswerte in der Sprache der Org. Felder, Bedingungen, Warten und Webhooks behalten den Rohwert.
- **Empfänger:** Das Feld „An“ erlaubt Platzhalter mit Ziffern (`{step_for_each_ab12cd34.email}`).

## Nicht-Ziele

- Doppelte Mails verhindern, wenn eine Person auf zwei Listen steht.
- Ticketkäufer, Warteliste, Dauerlisten.
