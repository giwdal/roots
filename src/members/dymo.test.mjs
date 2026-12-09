import { test } from "node:test"
import assert from "node:assert/strict"
import { DYMO_SERVICES, dymoPrinter, dymoText, printOnDymo } from "./dymo.ts"

const printers = `<Printers><TapePrinter><Name>DYMO LabelWriter 450 DUO Tape</Name><IsConnected>True</IsConnected></TapePrinter>
<LabelWriterPrinter><Name>Old LW</Name><IsConnected>False</IsConnected></LabelWriterPrinter>
<LabelWriterPrinter><Name>DYMO LabelWriter 450 DUO Label</Name><ModelName>x</ModelName><IsConnected>True</IsConnected></LabelWriterPrinter></Printers>`

test("printer: first connected LabelWriter, tape side and offline ones skipped, JSON-wrapped too", () => {
  assert.equal(dymoPrinter(printers), "DYMO LabelWriter 450 DUO Label")
  assert.equal(dymoPrinter(JSON.stringify(printers)), "DYMO LabelWriter 450 DUO Label")
  assert.equal(dymoPrinter("<Printers></Printers>"), null)
  assert.equal(dymoText("true"), "true")
})

// Routes starting with "http:" only answer over plain HTTP (service without certificates); others over HTTPS.
const fake = (routes) => async (url, init) => {
  const [https, http] = DYMO_SERVICES
  const u = String(url)
  const key = u.startsWith(https) ? u.slice(https.length) : u.startsWith(http) ? `http:${u.slice(http.length)}` : u
  const r = routes[key] ?? (key.startsWith("http:") ? new TypeError("fetch failed") : undefined)
  if (r instanceof Error) throw r
  if (typeof r === "function") return r(init)
  return new Response(r ?? "", { status: r === undefined ? 404 : 200 })
}

test("print: offline service, no printer, success with the label posted, refusal", async () => {
  const label = "/members/x/card.pdf?format=dymo"
  assert.deepEqual(await printOnDymo(label, fake({ [label]: "<DieCutLabel/>", "/GetPrinters": new TypeError("fetch failed") })), { ok: false, reason: "offline" })
  assert.deepEqual(await printOnDymo(label, fake({ [label]: "<DieCutLabel/>", "/GetPrinters": "<Printers/>" })), { ok: false, reason: "printer" })
  let sent
  const ok = await printOnDymo(label, fake({ [label]: "<DieCutLabel/>", "/GetPrinters": printers, "/PrintLabel": (init) => ((sent = new URLSearchParams(init.body)), new Response("true")) }))
  assert.deepEqual(ok, { ok: true, printer: "DYMO LabelWriter 450 DUO Label" })
  assert.equal(sent.get("printerName"), "DYMO LabelWriter 450 DUO Label")
  assert.equal(sent.get("labelXml"), "<DieCutLabel/>")
  assert.equal((await printOnDymo(label, fake({ [label]: "x", "/GetPrinters": printers, "/PrintLabel": () => new Response('"bad label"', { status: 500 }) }))).reason, "failed")
  assert.equal((await printOnDymo(label, fake({}))).reason, "failed")
  // No certificates yet: HTTPS fails, plain HTTP prints.
  const plain = await printOnDymo(label, fake({ [label]: "x", "/GetPrinters": new TypeError("tls"), "http:/GetPrinters": printers, "http:/PrintLabel": () => new Response("true") }))
  assert.deepEqual(plain, { ok: true, printer: "DYMO LabelWriter 450 DUO Label" })
})
