import { test } from "node:test"
import assert from "node:assert/strict"
import { PDFDocument, StandardFonts } from "pdf-lib"
import { asLabel, cardLayout, cardLines, cardPdf, labelText, LABELS, LABEL_KEYS } from "./card-pdf.ts"
import { winAnsi } from "../tickets/pdf.ts"

const MM = 72 / 25.4
const DOT = 72 / 300
const card = { org: "Kulturverein Übermorgen Sonnenschein e.V.", name: "Maximilian-Alexander-Schmidt-Wiesenthal 🎉", number: "Nr. 1042", type: "Fördermitglied ermäßigt", code: "ABCDEFGH2345" }
const doc = await PDFDocument.create()
const fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), mono: await doc.embedFont(StandardFonts.Courier) }

test("layout: module is whole printer dots, quiet zone 4, 3 mm margin", () => {
  for (const [key, dots] of [["s0929100", 18], ["s0722560", 14], ["s0929110", 22], ["s0722540", 10]]) {
    const l = cardLayout(key, 21)
    assert.equal(l.dots, dots)
    assert.ok(Math.abs(l.module - dots * DOT) < 1e-9)
    assert.ok(Math.abs(l.pageW - LABELS[key].w * MM) < 0.01 && Math.abs(l.pageH - LABELS[key].h * MM) < 0.01)
    assert.ok(l.qrX - 4 * l.module >= 3 * MM - 1e-6)
    assert.ok(l.qrY - 4 * l.module >= 3 * MM - 1e-6)
    assert.ok(l.qrY + 25 * l.module <= l.pageH - 3 * MM + 1e-6)
    assert.ok(l.textX >= l.qrX + 25 * l.module - 1e-6)
    assert.ok(l.textX + l.textW <= l.pageW - 3 * MM + 1e-6)
  }
})

test("lines: long words shrink or cut, stay inside, never below 7 pt", () => {
  for (const key of LABEL_KEYS) {
    const l = cardLayout(key, 21)
    const lines = cardLines(card, l, fonts)
    assert.ok(lines.some((x) => x.font === "bold"))
    assert.ok(lines.some((x) => x.text === "ABCDEFGH2345" && x.font === "mono"))
    assert.ok(lines.some((x) => x.text.includes("Übermorgen") || x.text.startsWith("Kulturverein")))
    for (const x of lines) {
      assert.ok(x.size >= 7, `${x.text} ${x.size}`)
      assert.ok(x.x + fonts[x.font].widthOfTextAtSize(x.text, x.size) <= l.pageW - 3 * MM + 0.01, `${key}: ${x.text}`)
      assert.ok(x.y >= 3 * MM - 0.01 && x.y + x.size <= l.pageH - 3 * MM + 0.01, `${key}: ${x.text} y`)
      assert.ok(!/🎉/.test(x.text))
    }
  }
})

test("pdf: one page per card, exact label size", async () => {
  const pdf = await cardPdf([card, { ...card, number: null, type: null }], "s0929100")
  const loaded = await PDFDocument.load(pdf)
  assert.equal(loaded.getPageCount(), 2)
  const { width, height } = loaded.getPage(0).getSize()
  assert.ok(Math.abs(width - 89 * MM) < 0.01 && Math.abs(height - 51 * MM) < 0.01)
})

test("winAnsi: one ? per emoji, umlauts stay", () => {
  assert.equal(winAnsi("Jana 🌸"), "Jana ?")
  assert.equal(winAnsi("Jürgen 👍🏽 Öz"), "Jürgen ?? Öz") // emoji + skin tone = two characters
})

test("asLabel / labelText", () => {
  assert.equal(asLabel("s0722560"), "s0722560")
  for (const bad of ["S0722560", "bogus", "", null, undefined, 1]) assert.equal(asLabel(bad), undefined)
  assert.equal(labelText("s0929100"), "89 × 51 mm · S0929100")
  assert.equal(labelText("s0929110"), "106 × 62 mm · S0929110")
  assert.equal(labelText("s0722540"), "57 × 32 mm · S0722540")
})

test("dymo: 57 × 32 label XML with the QR inside the margins and escaped text; other rolls null", async () => {
  const { cardDymoXml } = await import("./card-pdf.ts")
  const xml = await cardDymoXml({ ...card, org: "A & B <e.V.>" }, "s0722540")
  assert.match(xml, /<PaperName>30334 2-1\/4 in x 1-1\/4 in<\/PaperName>/)
  assert.match(xml, /<RoundRectangle X="0" Y="0" Width="3231" Height="1814"/)
  assert.ok(xml.includes("A &amp; B &lt;e.V.&gt;") && !xml.includes("A & B"))
  const [x, y, w, h] = /<\/ImageObject><Bounds X="(\d+)" Y="(\d+)" Width="(\d+)" Height="(\d+)"/.exec(xml).slice(1).map(Number)
  assert.ok(x >= 3 * 56.69 && y >= 3 * 56.69 && y + h <= 1814 - 3 * 56.69 && w === h, `${x} ${y} ${w}`)
  assert.equal((xml.match(/<TextObject>/g) ?? []).length >= 4, true)
  assert.equal(await cardDymoXml(card, "s0929100"), null)
})
