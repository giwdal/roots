// Workflow steps write {contact.first_name}; email templates only know flat keys ({first_name}, see render.ts).
const FLAT: Record<string, string> = { "contact.first_name": "first_name", "contact.last_name": "last_name", "contact.email": "email", "contact.name": "name", "org.name": "org" }

/** Map the dotted workflow placeholders that have a flat template equivalent; report the other dotted ones (left as they are). */
export function toTemplatePlaceholders(text: string): { text: string; unknown: string[] } {
  const unknown: string[] = []
  const out = text.replace(/\{([a-z_]+(?:\.[a-z_0-9]+)+)\}/gi, (m, key: string) => {
    if (FLAT[key]) return `{${FLAT[key]}}`
    if (!unknown.includes(key)) unknown.push(key)
    return m
  })
  return { text: out, unknown }
}
