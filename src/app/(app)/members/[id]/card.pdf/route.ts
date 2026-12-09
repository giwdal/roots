import { requirePerm } from "@/lib/context"
import { asLabel } from "@/members/card-pdf"
import { memberCardPdf } from "@/members/server"

// The member card as a Dymo label PDF, shown inline (the button opens it in a new tab; ⌘P prints it 1:1).
// `?format=dymo`: the label XML that "Direkt auf Dymo drucken" hands to DYMO Connect's local web service.
export async function GET(request: Request, { params }: RouteContext<"/members/[id]/card.pdf">) {
  const ctx = await requirePerm("members.view")
  const { id } = await params
  const q = new URL(request.url).searchParams
  const card = ctx.modules.has("members") && /^[0-9a-f-]{36}$/.test(id) ? await memberCardPdf(ctx.supabase, ctx.org.id, id, asLabel(q.get("label")), q.get("format") === "dymo") : null
  if (!card) return new Response("Not found", { status: 404 })
  return new Response(Buffer.from(card.bytes), {
    headers: { "content-type": card.type, "content-disposition": `inline; filename="${card.filename}"`, "cache-control": "private, no-store" },
  })
}
