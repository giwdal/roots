"use client"

import { useEffect, useRef } from "react"

/** Submits the surrounding form once on load (the sign-in link signs in by itself; the button stays for no-JS). */
export function AutoSubmit() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => ref.current?.closest("form")?.requestSubmit(), [])
  return <span ref={ref} hidden />
}
