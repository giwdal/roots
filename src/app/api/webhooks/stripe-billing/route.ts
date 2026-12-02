import { NextResponse } from "next/server"
import { applySubscription } from "@/billing/stripe-billing"
import { stripe } from "@/lib/stripe"

// roots' own subscriptions (Stripe Billing on the platform account), separate from the orgs' payment webhooks
// (/api/webhooks/stripe). Signing secret: STRIPE_BILLING_WEBHOOK_SECRET. Subscription events are written idempotently
// (by subscription id), so retries are harmless; a failure returns 500 and Stripe retries.
export async function POST(request: Request) {
  const secret = process.env.STRIPE_BILLING_WEBHOOK_SECRET
  if (!secret) return new NextResponse("Not configured", { status: 404 })
  const body = await request.text()
  let event
  try {
    event = stripe().webhooks.constructEvent(body, request.headers.get("stripe-signature") ?? "", secret)
  } catch {
    return new NextResponse("Invalid signature", { status: 400 })
  }
  try {
    if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted")
      await applySubscription(event.data.object)
  } catch (e) {
    console.error("stripe-billing webhook", event.type, e)
    return new NextResponse("Failed", { status: 500 })
  }
  return NextResponse.json({ received: true })
}
