"use server"

import { redirect } from "next/navigation"
import { getT } from "@/i18n/server"
import { back } from "@/lib/back"
import { siteActionPath, siteUrl } from "@/lib/url"
import { payAgain } from "@/payments/pay-link"
import { getSite } from "../../data"

// Public: whoever has the pay link starts a new checkout for that unpaid order and comes back to the pay page.
export async function payNow(fd: FormData) {
  const site = String(fd.get("site") ?? "")
  const order = String(fd.get("order") ?? "")
  const s = await getSite(site)
  if (!s || !/^[0-9a-f-]{36}$/.test(order)) redirect("/")
  let url: string
  try {
    url = await payAgain(s.org.id, order, siteUrl(site, `/pay/${order}`, s.org.site_domain))
  } catch (e) {
    console.error("pay link", order, e)
    back(siteActionPath(site, `/pay/${order}`), { error: (await getT())("shop.unavailable") })
  }
  redirect(url)
}
