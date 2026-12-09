// The member card as a Dymo label PDF (LabelWriter 450, direct thermal, 300 dpi, black only): one page per card, the
// page exactly the label's size so the driver prints it 1:1. QR as vector squares whose module is a whole number of
// printer dots (sharp edges, no grey), 4 modules quiet zone, everything 3 mm from the label edge (feed tolerance).
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib"
import QRCode from "qrcode"
import { winAnsi, wrap } from "../tickets/pdf.ts"

/** Dymo rolls (label side), width × height in mm as the PDF page (landscape). */
export const LABELS = { s0722540: { w: 57, h: 32 }, s0929100: { w: 89, h: 51 }, s0722560: { w: 89, h: 41 }, s0929110: { w: 106, h: 62 } } as const
export type LabelKey = keyof typeof LABELS
export const LABEL_KEYS = Object.keys(LABELS) as LabelKey[]
export const DEFAULT_LABEL: LabelKey = "s0722540"
/** A label key from untrusted input (form, query, DB), else undefined. */
export const asLabel = (v: unknown) => LABEL_KEYS.find((k) => k === v)
/** "89 × 51 mm · S0929100": the one way the App names a label (settings, print menu). */
export const labelText = (k: LabelKey) => `${LABELS[k].w} × ${LABELS[k].h} mm · ${k.toUpperCase()}`

/** `number` comes formatted ("Nr. 1042"). */
export type PdfCard = { org: string; name: string; number: string | null; type: string | null; code: string }

const MM = 72 / 25.4
const DOT = 72 / 300
const MARGIN = 3 * MM
const QUIET = 4
const MIN_SIZE = 7

export function cardLayout(label: LabelKey, modules: number) {
  const { w, h } = LABELS[label]
  const pageW = w * MM
  const pageH = h * MM
  const dots = Math.floor((pageH - 2 * MARGIN) / (modules + 2 * QUIET) / DOT)
  const mod = dots * DOT
  const box = (modules + 2 * QUIET) * mod
  // QR corner on the 300 dpi grid, so module edges fall on printer dot edges.
  const qrX = Math.ceil((MARGIN + QUIET * mod) / DOT) * DOT
  const qrY = Math.round(((pageH - box) / 2 + QUIET * mod) / DOT) * DOT
  const textX = qrX + (modules + QUIET) * mod
  return { pageW, pageH, dots, module: mod, qrX, qrY, textX, textW: pageW - textX - MARGIN }
}

export type CardLine = { text: string; size: number; font: "regular" | "bold" | "mono"; x: number; y: number }
type Layout = ReturnType<typeof cardLayout>

/** The text lines, vertically centred right of the QR: each field shrinks (1 pt steps, never below 7 pt) until it fits, else is cut with "…". */
export function cardLines(card: PdfCard, layout: Layout, fonts: Record<CardLine["font"], PDFFont>): CardLine[] {
  const max = layout.textW
  const lead = (size: number) => size * 1.25
  const build = (nameLines: number) => {
    const fields: { text: string | null; font: CardLine["font"]; size: number; lines: number; gap: number }[] = [
      { text: card.org, font: "regular", size: 8, lines: 1, gap: 3 },
      { text: card.name, font: "bold", size: 12, lines: nameLines, gap: 3 },
      { text: card.number, font: "regular", size: 9, lines: 1, gap: 1 },
      { text: card.type, font: "regular", size: 9, lines: 1, gap: 3 },
      { text: card.code, font: "mono", size: 9, lines: 1, gap: 0 },
    ]
    const blocks = fields
      .filter((f) => f.text?.trim())
      .map((f) => ({ ...f, ...fit(winAnsi(f.text!.trim()), fonts[f.font], f.size, f.lines) }))
    return { blocks, height: blocks.reduce((s, b) => s + b.out.length * lead(b.fit) + b.gap, 0) - (blocks.at(-1)?.gap ?? 0) }
  }
  // Low labels (57 × 32 mm) have no room for a two-line name.
  let { blocks, height } = build(2)
  if (height > layout.pageH - 2 * MARGIN) ({ blocks, height } = build(1))
  let top = (layout.pageH + height) / 2
  const out: CardLine[] = []
  for (const b of blocks) {
    for (const text of b.out) {
      out.push({ text, size: b.fit, font: b.font, x: layout.textX, y: top - b.fit })
      top -= lead(b.fit)
    }
    top -= b.gap
  }
  return out

  function fit(text: string, f: PDFFont, start: number, lines: number) {
    const fits = (parts: string[], size: number) => parts.every((p) => f.widthOfTextAtSize(p, size) <= max)
    for (let size = start; size > MIN_SIZE; size--) {
      const all = wrap(text, f, size, max, Infinity)
      if (all.length <= lines && fits(all, size)) return { fit: size, out: all }
    }
    const all = wrap(text, f, MIN_SIZE, max, Infinity)
    const kept = all.slice(0, lines)
    return { fit: MIN_SIZE, out: kept.map((p, i) => cut(p, i === kept.length - 1 && all.length > lines)) }

    function cut(p: string, more: boolean) {
      if (!more && f.widthOfTextAtSize(p, MIN_SIZE) <= max) return p
      let s = p
      while (s && f.widthOfTextAtSize(`${s}…`, MIN_SIZE) > max) s = s.slice(0, -1)
      return `${s.trimEnd()}…`
    }
  }
}

export async function cardPdf(cards: PdfCard[], label: LabelKey): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), mono: await doc.embedFont(StandardFonts.Courier) }
  const black = rgb(0, 0, 0)
  for (const card of cards) {
    const qr = QRCode.create(card.code, { errorCorrectionLevel: "M" }).modules
    const n = qr.size
    const l = cardLayout(label, n)
    const page = doc.addPage([l.pageW, l.pageH])
    // One path of all dark runs (module units, SVG y down from the QR's top edge): a single fill, no seams between squares.
    let path = ""
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        if (!qr.get(r, c)) continue
        const start = c
        while (c + 1 < n && qr.get(r, c + 1)) c++
        path += `M${start} ${r}h${c - start + 1}v1h${start - c - 1}z`
      }
    page.drawSvgPath(path, { x: l.qrX, y: l.qrY + n * l.module, scale: l.module, color: black, borderWidth: 0 })
    for (const x of cardLines(card, l, fonts)) page.drawText(x.text, { x: x.x, y: x.y, size: x.size, font: fonts[x.font], color: black })
  }
  return doc.save()
}
