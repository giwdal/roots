import { redirect } from "next/navigation"

// The email automations became workflows sending templates: their mails are listed under E-Mail-Vorlagen.
export default function AutomationsRedirect() {
  redirect("/email/templates")
}
