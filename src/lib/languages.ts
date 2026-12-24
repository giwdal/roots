// Languages a contact can have (contacts.language): ISO 639-1 codes. Labels come from Intl in the viewer's language
// ("de" → "Deutsch" / "German"), so there are no texts to translate. A new language = add its code here.
export const LANGUAGES = ["de", "en", "fr", "es", "it", "pt", "nl", "pl", "tr", "ru", "uk", "ar"] as const
export type Language = (typeof LANGUAGES)[number]

// Every way an import or API may name a language: the code, a region form ("en-US", "de_DE") and the name in German and English.
const NAMES = new Map<string, Language>(
  LANGUAGES.flatMap((code) => [code, ...["de", "en"].map((l) => new Intl.DisplayNames([l], { type: "language" }).of(code)!)].map((n) => [n.toLowerCase(), code] as const)),
)

/** "de", "de-DE", "German", "Deutsch", "English (US)" → the code; "" → null; anything else → undefined (unknown). */
export function languageCode(raw: string): Language | null | undefined {
  const s = raw.trim().toLowerCase()
  if (!s) return null
  return NAMES.get(s) ?? NAMES.get(s.split(/[-_ (/]/)[0].trim()) ?? s.split(/\s*\/\s*/).map((x) => NAMES.get(x)).find(Boolean)
}

/** The language's name in `locale`, e.g. ("en", "de") → "Englisch". */
export const languageLabel = (code: string, locale: string) => new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code

export const languageOptions = (locale: string) =>
  LANGUAGES.map((code) => ({ value: code, label: languageLabel(code, locale) })).sort((a, b) => a.label.localeCompare(b.label, locale))
