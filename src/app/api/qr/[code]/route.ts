import QRCode from "qrcode"

// A member card's QR code as a PNG for emails ({member_qr}; mail clients don't show SVG or data: images). Only member
// codes (12 characters of new_member_code()'s alphabet), so this is no open QR generator; the code is in the mail anyway.
export async function GET(_: Request, { params }: RouteContext<"/api/qr/[code]">) {
  const { code } = await params
  if (!/^[A-HJ-NP-Z2-9]{12}$/.test(code)) return new Response("Not found", { status: 404 })
  const png = await QRCode.toBuffer(code, { type: "png", width: 360, margin: 2, errorCorrectionLevel: "M" })
  return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable" } })
}
