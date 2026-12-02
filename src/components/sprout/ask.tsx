"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowUpIcon, LockIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/client"
import { SproutOrb } from "./sprout-orb"

/**
 * Entry point on the home page: the question opens Sprout's panel and runs there as a new chat. `locked` (no roots KI
 * plan, no org key) disables it and shows the same way in as the panel's gate.
 */
export function SproutAsk({ locked = false, canSetUp = false }: { locked?: boolean; canSetUp?: boolean }) {
  const t = useT()
  const [text, setText] = useState("")
  const ask = (q: string) => {
    if (locked || !q.trim()) return
    window.dispatchEvent(new CustomEvent("sprout:ask", { detail: q.trim() }))
    setText("")
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        ask(text)
      }}
      className="grid gap-3 rounded-xl border bg-card p-3 focus-within:ring-2 focus-within:ring-ring/50"
    >
      <div className="flex items-center gap-2">
        <SproutOrb size={36} still className="text-foreground" label="Sprout" />
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              ask(text)
            }
          }}
          rows={1}
          disabled={locked}
          placeholder={t("sprout.placeholder")}
          aria-label={t("sprout.placeholder")}
          className="min-h-9 w-full resize-none bg-transparent py-1.5 text-sm outline-none field-sizing-content"
        />
        <Button type="submit" size="icon-sm" disabled={locked || !text.trim()} aria-label={t("sprout.send")}>
          {locked ? <LockIcon /> : <ArrowUpIcon />}
        </Button>
      </div>
      {locked ? (
        <div className="grid gap-2 border-t pt-3 text-sm">
          <p className="font-medium">{t("sprout.gateTitle")}</p>
          <p className="text-muted-foreground">{canSetUp ? t("sprout.gateText") : `${t("sprout.gateText")} ${t("sprout.gateAskAdmin")}`}</p>
          {canSetUp && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" render={<Link href="/settings/subscription" />} nativeButton={false}>
                {t("sprout.gateSubscribe")}
              </Button>
              <Button size="sm" variant="outline" render={<Link href="/settings/assistant" />} nativeButton={false}>
                {t("sprout.gateSetUp")}
              </Button>
            </div>
          )}
        </div>
      ) : (
      <div className="flex flex-wrap gap-2">
        {(["today", "overdue", "event"] as const).map((k) => (
          <Button key={k} type="button" size="sm" variant="outline" onClick={() => ask(t.dynamic(`sprout.ideas.${k}`))}>
            {t.dynamic(`sprout.ideas.${k}`)}
          </Button>
        ))}
      </div>
      )}
    </form>
  )
}
