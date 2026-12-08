import { requirePerm } from "@/lib/context"
import { LABEL_KEYS } from "@/members/card-pdf"
import { memberCardPdf } from "@/members/server"

// The member card as a Dymo label PDF, shown inline (the button opens it in a new tab; ⌘P prints it 1:1).
export async function GET(request: Request, { params }: RouteContext<"/members/[id]/card.pdf">) {
  const ctx = await requirePerm("members.view")
  const { id } = await params
  const wanted = new URL(request.url).searchParams.get("label")
  const card = ctx.modules.has("members") && /^[0-9a-f-]{36}$/.test(id) ? await memberCardPdf(ctx.supabase, ctx.org.id, id, LABEL_KEYS.find((k) => k === wanted)) : null
  if (!card) return new Response("Not found", { status: 404 })
  return new Response(Buffer.from(card.bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${card.filename}"`, "cache-control": "private, no-store" },
  })
}
