// Printing without a print dialog through DYMO Connect for Desktop's local web service (the one its
// dymo.connect.framework.js talks to; on a Mac the app DYMO.WebApi.Mac.Host). The browser calls it directly, so it
// prints on the box office's own LabelWriter. It serves HTTPS once its certificates are installed (needs the admin
// password once), plain HTTP before; browsers allow http://127.0.0.1 from an https page. shortcut: only the first port
// the framework tries; scan 41951–41960 if a machine ever runs it elsewhere.
export const DYMO_SERVICES = ["https://127.0.0.1:41951/DYMO/DLS/Printing", "http://127.0.0.1:41951/DYMO/DLS/Printing"]

/** The service answers JSON-encoded strings (`"<Printers>…"`, `true`); older versions plain text. */
export const dymoText = (body: string) => (body.trimStart().startsWith('"') ? (JSON.parse(body) as string) : body)

/** The first connected label printer in GetPrinters' answer (a 450 DUO also lists its tape side, which isn't a LabelWriterPrinter). */
export function dymoPrinter(xml: string): string | null {
  for (const [, inner] of dymoText(xml).matchAll(/<LabelWriterPrinter>([\s\S]*?)<\/LabelWriterPrinter>/g)) {
    const name = /<Name>([\s\S]*?)<\/Name>/.exec(inner)?.[1]?.trim()
    if (name && /<IsConnected>\s*True\s*<\/IsConnected>/i.test(inner)) return name.replace(/&amp;/g, "&")
  }
  return null
}

/** The PrintLabel form: one copy, the label as it is. */
export function dymoPrintBody(printer: string, labelXml: string) {
  return new URLSearchParams({ printerName: printer, printParamsXml: "<LabelWriterPrintParams><Copies>1</Copies></LabelWriterPrintParams>", labelXml, labelSetXml: "" })
}

/** iPad / iPhone (iPadOS reports itself as a Mac, but with touch points): no DYMO Connect web service there. */
export const appleTouch = (n: { userAgent: string; platform: string; maxTouchPoints: number }) => /iPad|iPhone|iPod/.test(n.userAgent) || (n.platform === "MacIntel" && n.maxTouchPoints > 1)

export type DymoResult = { ok: true; printer: string } | { ok: false; reason: "offline" | "printer" | "failed"; detail?: string }

/** Fetches the label XML from `labelHref` and prints it on the first connected LabelWriter. */
export async function printOnDymo(labelHref: string, f: typeof fetch = fetch): Promise<DymoResult> {
  try {
    return await print(labelHref, f)
  } catch {
    // roots unreachable (offline, signed out) or the service gone between the two calls.
    return { ok: false, reason: "failed" }
  }
}

async function print(labelHref: string, f: typeof fetch): Promise<DymoResult> {
  const label = await f(labelHref)
  if (!label.ok) return { ok: false, reason: "failed", detail: `${label.status}` }
  const xml = await label.text()
  let service = "", printers = ""
  for (const s of DYMO_SERVICES) {
    try {
      printers = await (await f(`${s}/GetPrinters`)).text()
      service = s
      break
    } catch {}
  }
  if (!service) return { ok: false, reason: "offline" }
  const printer = dymoPrinter(printers)
  if (!printer) return { ok: false, reason: "printer" }
  const res = await f(`${service}/PrintLabel`, { method: "POST", body: dymoPrintBody(printer, xml) })
  const body = dymoText(await res.text())
  return res.ok && String(body).trim().toLowerCase() === "true" ? { ok: true, printer } : { ok: false, reason: "failed", detail: String(body).slice(0, 200) }
}
