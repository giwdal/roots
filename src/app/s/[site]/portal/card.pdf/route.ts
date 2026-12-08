import { createAdminClient } from "@/lib/supabase/admin"
import { LABEL_KEYS } from "@/members/card-pdf"
import { memberCardPdf } from "@/members/server"
import { getPortalContact } from "@/portal/session"
import { getSite } from "../../data"

// The signed-in member's own card as a Dymo label PDF (?label=, else the org's label format), shown inline in a new tab. Only while
// the newest membership runs, like the card tab.
export async function GET(request: Request, { params }: RouteContext<"/s/[site]/portal/card.pdf">) {
  const { site } = await params
  const s = await getSite(site)
  const me = s && (await getPortalContact(s.org.id))
  if (!s || !me) return new Response("Not found", { status: 404 })
  const db = createAdminClient()
  const { data: m } = await db
    .from("memberships")
    .select("id")
    .eq("org_id", s.org.id)
    .eq("contact_id", me.contact.id)
    .is("deleted_at", null)
    .order("starts_on", { ascending: false })
    .limit(1)
    .maybeSingle()
  const wanted = new URL(request.url).searchParams.get("label")
  const card = m && (await memberCardPdf(db, s.org.id, m.id, LABEL_KEYS.find((k) => k === wanted)))
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" })
  if (!card || card.contactId !== me.contact.id || (card.endsOn && card.endsOn < today)) return new Response("Not found", { status: 404 })
  return new Response(Buffer.from(card.bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${card.filename}"`, "cache-control": "private, no-store" },
  })
}
