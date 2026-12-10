import { cookies } from "next/headers"
import { FLASH, readFlash } from "@/lib/flash"
import { FlashToast } from "./flash-toast"

/** The last action's result (back()) as a toast; rendered once in the root layout, read fresh on every render. */
export async function Flash() {
  const f = readFlash((await cookies()).get(FLASH)?.value)
  return f ? <FlashToast {...f} /> : null
}
