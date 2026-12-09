// Door devices keep each event's ticket and member list in localStorage (`roots-scan-<event>`) for offline use.
// Old lists go away (#37): on the scanner only the open event's list stays, on sign-out none. Unsent check-ins stay.
export function pruneScanData(keepEventId?: string) {
  let keys: string[] = []
  try {
    keys = Object.keys(localStorage)
  } catch {
    return
  }
  for (const key of keys) {
    if (!/^roots-scan-[0-9a-f-]{36}$/.test(key) || key === `roots-scan-${keepEventId}`) continue
    try {
      const queue = (JSON.parse(localStorage.getItem(key) ?? "{}") as { queue?: string[] }).queue ?? []
      if (queue.length) localStorage.setItem(key, JSON.stringify({ list: {}, members: [], at: "", queue }))
      else localStorage.removeItem(key)
    } catch {
      localStorage.removeItem(key)
    }
  }
}

/** SHA-256 (hex) of a cleaned card code, as in the door's offline list (`member_door_list`). Null without Web Crypto. */
export async function codeHash(clean: string): Promise<string | null> {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clean))
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("")
  } catch {
    return null
  }
}
