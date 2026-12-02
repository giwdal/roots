import Link from "next/link"
import { Button } from "@/components/ui/button"

/**
 * A feature the org doesn't have yet (no plan, no own setup): a blurred preview of what it looks like, and on top what
 * it is plus the ways to get it ("Abonnieren" → Settings › Abo, an own setup …). Generic for every plan-gated feature.
 */
export function UpgradeGate({ title, text, actions, preview }: { title: string; text: string; actions: { href: string; label: string; primary?: boolean }[]; preview: React.ReactNode }) {
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <div aria-hidden className="pointer-events-none select-none p-4 opacity-60 blur-[3px]">
        {preview}
      </div>
      <div className="absolute inset-x-4 top-1/2 grid -translate-y-1/2 gap-3 rounded-xl border bg-background/95 p-5 shadow-lg">
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{text}</p>
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <Button key={a.href} size="sm" variant={a.primary ? "default" : "outline"} render={<Link href={a.href} />} nativeButton={false}>
              {a.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  )
}
