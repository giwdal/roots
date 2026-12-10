"use client"

import { useEffect } from "react"
import { toast } from "sonner"

const shown = new Set<string>() // a flash stays ~10 s: renders in that time (navigation) don't toast it again

export function FlashToast({ id, ok, error }: { id: string; ok?: string; error?: string }) {
  useEffect(() => {
    if (shown.has(id)) return
    shown.add(id)
    if (error) toast.error(error, { id: error, duration: 8000 })
    else if (ok) toast.success(ok, { id: ok })
  }, [id, ok, error])
  return null
}
