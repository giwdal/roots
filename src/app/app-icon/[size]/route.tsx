import { ImageResponse } from "next/og"

// The installed App's icon (home screen, splash): the Sprout seedling (same paths as public/icon.svg) on the dark tile
// (iOS fills transparency with black). Sizes 180 (iOS), 192, 512; `maskable` keeps it inside Android's safe zone.
export async function GET(_: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: raw } = await params
  const maskable = raw.endsWith("-maskable")
  const size = [180, 192, 512].includes(Number.parseInt(raw)) ? Number.parseInt(raw) : 512
  const art = size * (maskable ? 0.5 : 0.66)
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#18181b" }}>
        <svg width={art} height={art} viewBox="0 0 32 32">
          <path d="M16 28.5c-.2-4.5.3-8.5 1-12" fill="none" stroke="#fafafa" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M16.6 16.2C16.4 9.6 11.6 5.3 3.5 5.9c-.4 7.4 4.6 11.4 13.1 10.3Z" fill="#fafafa" />
          <path d="M17.2 14.4c.8-5.6 5-9 11.3-8.3.3 6.2-3.9 9.5-11.3 8.3Z" fill="#fafafa" />
          <path d="M8.5 28.5h15" fill="none" stroke="#fafafa" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=86400" } },
  )
}
