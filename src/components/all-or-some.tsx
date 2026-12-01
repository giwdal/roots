"use client"

import { useState } from "react"

/**
 * "Alle …" or a few of a list, as checkboxes: "Alle" is ticked while none of the others is; ticking it clears them,
 * ticking one unticks "Alle". Posts only the picked values under `name` (none = all), like a plain checkbox group.
 */
export function AllOrSome({ name, allLabel, options, defaultValue }: { name: string; allLabel: string; options: { value: string; label: string }[]; defaultValue: string[] }) {
  const [picked, setPicked] = useState(defaultValue)
  return (
    <>
      <label className="flex min-h-8 w-fit items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={!picked.length} onChange={() => setPicked([])} />
        {allLabel}
      </label>
      {options.map((o) => (
        <label key={o.value} className="flex min-h-8 w-fit items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            name={name}
            value={o.value}
            checked={picked.includes(o.value)}
            onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.value] : p.filter((x) => x !== o.value)))}
          />
          {o.label}
        </label>
      ))}
    </>
  )
}
