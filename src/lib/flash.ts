// The result of the last server action (see back()): { id, ok } or { id, error }, URI-encoded JSON, ~10 s.
export const FLASH = "flash"
export type Flash = { id: string; ok?: string; error?: string }

export function readFlash(raw: string | undefined | null): Flash | null {
  if (!raw) return null
  try {
    const f = JSON.parse(decodeURIComponent(raw)) as Flash
    return typeof f?.id === "string" && (typeof f.ok === "string" || typeof f.error === "string") ? f : null
  } catch {
    return null
  }
}

/** In the browser: the flash cookie's error, if the last action failed. */
export const flashError = () => readFlash(document.cookie.match(/(?:^|; )flash=([^;]*)/)?.[1])?.error
