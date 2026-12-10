import { NextResponse } from "next/server"
import { reportCounts } from "@/billing/stripe-billing"
import { expireTrials } from "@/billing/subscriptions"
import { generateAllSeries } from "@/shifts/server"
import { pollTelegram } from "@/integrations/telegram"
import { deliverDue } from "@/events/worker"
import { processSchedules, processWorkflowRuns } from "@/automations/server"
import { processEmailQueue } from "@/email/server"
import { migrateMails } from "@/email/migrate-server"
import { createAdminClient } from "@/lib/supabase/admin"
import { offerWaitlist } from "@/tickets/waitlist"
import { fulfilPending } from "@/payments/server"
import { checkDomains } from "@/domains/server"
import { kickAudio } from "@/shop/audio"
import { shopReleases } from "@/shop/server"

// Called by pg_cron when worker_due() says something is due, and hourly (or `npm run worker` locally). Protected by CRON_SECRET.
// New step here = its due condition in public.worker_due(), else it only runs hourly.
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
    return new NextResponse("Unauthorized", { status: 401 })
  await pollTelegram().catch(console.error)
  await checkDomains().catch(console.error) // own domains: pending ones until live, live ones still pointing to us (before deliveries: "connected" goes out now)
  let sent = 0
  for (let round = 0; round < 10; round++) {
    const n = await deliverDue() // routes new events first
    sent += n
    if (n === 0) break
  }
  // Workflows: due schedules start runs, then runs (new events, due waits), before the email queue so mails go out now.
  await processSchedules().catch(console.error)
  for (let round = 0; round < 5; round++) if ((await processWorkflowRuns().catch((e) => (console.error(e), 0))) === 0) break
  // Email module queue (campaigns + automations), after the events so automations of new events are queued.
  const emails = await processEmailQueue().catch((e) => (console.error(e), 0))
  await generateAllSeries().catch(console.error) // recurring shifts stay 8 weeks ahead
  await offerWaitlist().catch(console.error) // freed seats → next on the event waiting lists
  await createAdminClient().rpc("renew_rentals") // contracts that renew themselves (no notice) run on
  await fulfilPending().catch(console.error) // paid orders whose fulfilment crashed or failed
  await shopReleases().catch(console.error) // shop pre-orders: release day unlocks downloads + mails the buyers
  await migrateMails().catch(console.error) // old email automations + own shop texts → templates/workflows (idempotent)
  if ((await createAdminClient().rpc("audio_due")).data) kickAudio() // shop music: conversions / album ZIPs (own route with ffmpeg)
  // Empty the trash (soft-deleted rows past their retention).
  const { data: purged } = await createAdminClient().rpc("purge_deleted")
  await createAdminClient().rpc("purge_portal_tokens") // expired portal logins/sessions
  // Plans priced by count (team, members): once a day the number beyond what's included goes to Stripe (runs hourly; 02 UTC).
  if (new Date().getUTCHours() === 2) await reportCounts().catch(console.error)
  await expireTrials().catch(console.error) // trials given without payment end on their date
  await createAdminClient().from("form_submissions").delete().eq("status", "pending").lt("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()) // double opt-in never confirmed: 30 days
  await createAdminClient().from("email_log").delete().lt("created_at", new Date(Date.now() - 90 * 86_400_000).toISOString()) // mail log: 90 days
  return NextResponse.json({ sent, emails, purged })
}
