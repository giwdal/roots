import { notFound } from "next/navigation"
import { requirePerm } from "@/lib/context"
import { titled } from "@/lib/title"

export const generateMetadata = titled("email.nav")

// Kommunikation › Kampagnen, E-Mail-Vorlagen and Versand (own nav entries); provider settings under the gear.
export default async function EmailLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePerm("email.view")
  if (!ctx.modules.has("email")) notFound()
  return <div className="grid min-w-0 gap-6">{children}</div>
}

export const instant = false
