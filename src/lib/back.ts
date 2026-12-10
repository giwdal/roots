import { cookies } from "next/headers"
import { redirect, RedirectType } from "next/navigation"
import { FLASH } from "@/lib/flash"

// Server actions end with back(path, { ok | error }): the result travels in a short-lived cookie, not in the URL,
// so saving on the same page keeps the page as it is (a new ?ok= would make Next mount the page anew: skeleton,
// scroll, open fields gone). <Flash> in the root layout shows it as a toast.
export function back(path: string, result: { error?: string; ok?: string }): never {
  const url = new URL(path, "http://x")
  url.searchParams.delete("error")
  url.searchParams.delete("ok")
  const msg = result.error ? { error: result.error } : result.ok ? { ok: result.ok } : null
  // cookies() is already resolved inside an action, so this runs before Next handles the redirect thrown below
  // (the redirect's render then sees the cookie: Next merges cookies set by the action into it).
  cookies()
    .then((c) => (msg ? c.set(FLASH, encodeURIComponent(JSON.stringify({ id: crypto.randomUUID(), ...msg })), { path: "/", maxAge: 10, sameSite: "lax" }) : c.delete(FLASH)))
    .catch(() => {})
  // Replace, not push (the Server Action default): an action on a page must not leave the same page twice in the
  // history (Back would seem to do nothing), and after creating or deleting, Back leads past the form / the gone record.
  redirect(url.pathname + url.search, RedirectType.replace)
}
