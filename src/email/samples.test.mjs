import assert from "node:assert/strict"
import { test } from "node:test"
import de from "../i18n/messages/de.json" with { type: "json" }
import { createT } from "../i18n/translate.ts"
import { renderSample, SAMPLE_CONTEXTS, SAMPLE_PLACEHOLDERS, samples } from "./samples.ts"

const t = createT("de", de)
const s = samples(t, "Verein & Co", "erika@example.org", "https://verein.example.org")

test("every sample fills every placeholder of its context", () => {
  for (const c of SAMPLE_CONTEXTS) {
    const all = SAMPLE_PLACEHOLDERS[c].map((p) => `{${p}}`).join(" ")
    const mail = renderSample(c, { subject: all, body: `<p>${all}</p>`, format: "rich" }, s[c], { name: "Verein & Co", logo: null })
    assert.doesNotMatch(mail.html, /\{[a-z_]+\}/, c)
    assert.doesNotMatch(mail.subject, /\{[a-z_]+\}/, c)
  }
})

