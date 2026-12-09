"use client"

import { useEffect, useRef } from "react"

// Sends the surrounding form once on load (the double opt-in confirm page): a person opening the mail's link is
// confirmed without a click, while link scanners that only fetch the page don't run this. The button stays as fallback.
export function AutoSubmit() {
  const ref = useRef<HTMLSpanElement>(null)
  const sent = useRef(false) // once, also under React's double effects in development
  useEffect(() => {
    if (sent.current) return
    sent.current = true
    ref.current?.closest("form")?.requestSubmit()
  }, [])
  return <span ref={ref} hidden />
}
