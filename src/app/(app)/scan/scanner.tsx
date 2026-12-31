"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react"
import { CameraIcon, CameraOffIcon, CheckIcon, CloudOffIcon, RefreshCwIcon, UndoIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/client"
import { cn } from "@/lib/utils"
import { localAdmit, queuedMember, visitLimitReached, type MemberAtDoor } from "@/members/door"
import { codeHash, pruneScanData } from "@/lib/door-device"
import { admitMember, checkIn, lookupCode, scanList, scanMembers, syncCheckIns, undoScan, type ScanEntry, type ScanResult } from "./actions"
import { MemberCard, memberClear } from "./member-card"
import { DoorPanel, PanelPerson } from "./door-panel"
import { doorChanged } from "./door-stats"

type Pt = { x: number; y: number }
type Detector = { detect(source: CanvasImageSource): Promise<{ rawValue: string; cornerPoints: Pt[] }[]> }

// Camera QR scanning: native BarcodeDetector (Chrome/Android) or jsQR (Safari/iPhone), plus typing the code.
// Offline: the ticket list is kept on the device (localStorage); without connection codes are checked against it and
// check-ins queue up until the device is online again. Members (card code or member number) work the same way: their
// list is kept too (with a hash of the card code, not the code), letting one in offline queues "member:<contact id>". ponytail: two offline devices can both let in the same ticket
// (reported as conflict on sync); the page must stay open (no service worker yet).
type Store = { list: Record<string, ScanEntry>; members?: MemberAtDoor[]; at: string; queue: string[] }
const KEY = (eventId: string) => `roots-scan-${eventId}`
const load = (eventId: string): Store => {
  try {
    return JSON.parse(localStorage.getItem(KEY(eventId)) ?? "") as Store
  } catch {
    return { list: {}, at: "", queue: [] }
  }
}
const save = (eventId: string, s: Store) => {
  try {
    localStorage.setItem(KEY(eventId), JSON.stringify(s))
  } catch {}
}
const NEXT_AFTER = 10 // seconds the green panel stays before the next person

// The door screen's frame: camera, `side` (search + list) on the left; on the right the panel: a scan result, else
// `panel` (the opened person / the Abendkasse, from the URL), else `idle` (ready + quick sale). A new `panelKey`
// (another person opened, Abendkasse) clears the scan result.
export function Scanner({ eventId, members, saleHref, panelKey, panel, idle, side, tabs, listView }: { eventId: string; members: boolean; saleHref: string | null; panelKey: string; panel: React.ReactNode; idle: React.ReactNode; side: React.ReactNode; tabs?: React.ReactNode; listView?: boolean }) {
  const router = useRouter()
  const [left, setLeft] = useState(NEXT_AFTER)
  const [shownKey, setShownKey] = useState(panelKey)
  const t = useT()
  const video = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState(false)
  const [found, setFound] = useState<{ w: number; h: number; pts: string } | null>(null)
  // The camera stays on between visits on this device (the door phone): switched on again after load.
  const toggleCamera = (on: boolean) => {
    setCamera(on)
    try {
      localStorage.setItem("roots-scan-camera", on ? "1" : "")
    } catch {}
  }
  // Only when the scanner is on screen (phones render the door's other views next to it, hidden).
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    try {
      if (localStorage.getItem("roots-scan-camera") && root.current?.offsetParent) Promise.resolve().then(() => setCamera(true))
    } catch {}
  }, [])
  const [last, setLast] = useState<(ScanResult & { code: string }) | null>(null)
  if (shownKey !== panelKey) {
    setShownKey(panelKey)
    setLast(null)
  }
  const personHref = (contactId: string) => {
    const p = new URLSearchParams(window.location.search)
    p.set("who", contactId)
    p.delete("sale")
    return `?${p}`
  }
  const [pending, start] = useTransition()
  const busy = useRef(false)
  const recent = useRef<{ code: string; at: number }>({ code: "", at: 0 })
  const [store, setStore] = useState<Store>({ list: {}, at: "", queue: [] })
  const online = useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb)
      window.addEventListener("offline", cb)
      return () => {
        window.removeEventListener("online", cb)
        window.removeEventListener("offline", cb)
      }
    },
    () => navigator.onLine,
    () => true,
  )
  const [syncNote, setSyncNote] = useState("")
  const update = (next: Store) => {
    save(eventId, next)
    setStore(next)
  }

  async function refresh() {
    try {
      const [list, members] = await Promise.all([scanList(eventId), scanMembers(eventId)])
      const cur = load(eventId)
      // Keep local check-ins that haven't been synced yet.
      const map = Object.fromEntries(list.map((e) => [e.code, cur.queue.includes(e.code) ? { ...e, status: "used" as const } : e]))
      const local = new Map(cur.members?.map((m) => [m.contact_id, m]))
      const mine = members.map((m) => (cur.queue.some((e) => queuedMember(e)?.contactId === m.contact_id) ? (local.get(m.contact_id) ?? m) : m))
      update({ list: map, members: mine, at: new Date().toISOString(), queue: cur.queue })
    } catch {}
  }

  async function sync() {
    const cur = load(eventId)
    if (!cur.queue.length) return
    try {
      const r = await syncCheckIns(eventId, cur.queue)
      update({ ...load(eventId), queue: [] })
      setSyncNote(t("tickets.synced", { count: r.synced }) + (r.conflicts.length ? ` · ${t("tickets.conflicts", { codes: r.conflicts.join(", ") })}` : ""))
    } catch {}
  }

  useEffect(() => {
    const on = () => sync().then(refresh)
    window.addEventListener("online", on)
    pruneScanData(eventId) // other events' lists don't stay on the device
    Promise.resolve().then(() => setStore(load(eventId))).then(on) // device list first, then server
    const timer = setInterval(() => navigator.onLine && on(), 60_000)
    return () => {
      window.removeEventListener("online", on)
      clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per event
  }, [eventId])

  // No connection: look the code up in the device list (no check-in yet).
  async function findMember(clean: string) {
    const hash = await codeHash(clean)
    return load(eventId).members?.find((x) => (hash && x.code_hash === hash) || x.number === clean)
  }

  async function peekLocally(code: string): Promise<ScanResult> {
    const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")
    const cur = load(eventId)
    const e = cur.list[clean]
    if (!e) {
      const m = await findMember(clean)
      return m ? { result: "ok", member: { ...m, result: m.checked_in_at ? "already" : "member" } } : { result: "invalid" }
    }
    return { result: e.status === "used" ? "used" : "valid", holder: e.holder, type: e.type }
  }

  // No connection: decide on the device and queue the check-in.
  async function checkLocally(code: string): Promise<ScanResult> {
    const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")
    const cur = load(eventId)
    const e = cur.list[clean]
    if (!e) {
      const m = await findMember(clean)
      return m ? { result: "ok", member: { ...m, result: m.checked_in_at ? "already" : visitLimitReached(m) ? "limit" : "member" } } : { result: "invalid" }
    }
    if (e.status === "used") return { result: "used", holder: e.holder, type: e.type }
    update({ ...cur, list: { ...cur.list, [clean]: { ...e, status: "used" } }, queue: [...cur.queue, clean] })
    return { result: "ok", holder: e.holder, type: e.type, at: new Date().toISOString() }
  }

  // Let in on the server, or on the device without connection (queued). Returns the result; the local list follows.
  async function doCheckIn(code: string): Promise<ScanResult> {
    let r: ScanResult
    try {
      r = navigator.onLine ? await checkIn(eventId, code) : await checkLocally(code)
      if (r.result === "error" && !navigator.onLine) r = await checkLocally(code)
    } catch {
      r = await checkLocally(code)
    }
    const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")
    const cur = load(eventId)
    if ((r.result === "ok" || r.result === "used") && cur.list[clean]?.status === "valid") update({ ...cur, list: { ...cur.list, [clean]: { ...cur.list[clean], status: "used" } } })
    return r
  }

  // No connection: let in on the device, sync later (conflict if another device let them in meanwhile).
  function admitLocally(contactId: string, override: boolean): MemberAtDoor {
    const cur = load(eventId)
    const m = cur.members?.find((x) => x.contact_id === contactId)
    if (!m) return { result: "invalid" }
    const { member, queue } = localAdmit(m, override, new Date().toISOString())
    if (queue) update({ ...cur, members: cur.members!.map((x) => (x.contact_id === contactId ? member : x)), queue: [...cur.queue, queue] })
    return member
  }

  async function doAdmit(contactId: string, override: boolean): Promise<MemberAtDoor | { result: "error"; message: string }> {
    try {
      const r = navigator.onLine ? await admitMember(eventId, contactId, override) : admitLocally(contactId, override)
      return r.result === "error" && !navigator.onLine ? admitLocally(contactId, override) : r
    } catch {
      return admitLocally(contactId, override)
    }
  }

  // Let in → green panel, the next person after a few seconds; the list and numbers follow.
  function show(r: ScanResult & { code: string }) {
    const ok = r.member ? r.member.result === "ok" : r.result === "ok"
    setLast(r)
    setLeft(NEXT_AFTER)
    navigator.vibrate?.(ok ? 80 : [80, 60, 80])
    if (ok) {
      doorChanged(!navigator.onLine)
      if (navigator.onLine) router.refresh()
    }
  }

  // One scan = one decision: a valid ticket and a member with nothing to decide are let in at once (Rückgängig is on
  // the green panel); anything else shows why, with what can be done (amber) or not (red).
  function submit(code: string) {
    const now = Date.now()
    if (busy.current || (code === recent.current.code && now - recent.current.at < 10_000)) return // same QR still in view
    busy.current = true
    recent.current = { code, at: now }
    start(async () => {
      let r: ScanResult
      try {
        r = navigator.onLine ? await lookupCode(eventId, code) : await peekLocally(code)
        if (r.result === "error" && !navigator.onLine) r = await peekLocally(code)
      } catch {
        r = await peekLocally(code) // request failed (bad venue Wi-Fi): fall back to the device list
      }
      if (r.result === "valid") r = await doCheckIn(code)
      else if (r.member && memberClear(r.member) && r.member.contact_id) {
        const m = await doAdmit(r.member.contact_id, false)
        r = m.result === "error" ? { ...r, result: "error", message: m.message, member: undefined } : { ...r, member: m }
      }
      show({ ...r, code })
      busy.current = false
    })
  }

  // Panel buttons: let a member in after all (amber), or take back what was just done.
  function admit(contactId: string, override = false) {
    start(async () => {
      const m = await doAdmit(contactId, override)
      if (m.result === "ok" && navigator.onLine) refresh()
      if (last) show(m.result === "error" ? { ...last, result: "error", message: m.message, member: undefined } : { ...last, member: m })
    })
  }

  function undo() {
    if (!last) return
    const contactId = last.member?.contact_id
    start(async () => {
      const clean = last.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")
      const cur = load(eventId)
      const entry = contactId ? cur.queue.find((e) => queuedMember(e)?.contactId === contactId) : cur.queue.includes(clean) ? clean : undefined
      let done = false
      if (entry) {
        // Not sent yet: just forget it on the device.
        const list = !contactId && cur.list[clean] ? { ...cur.list, [clean]: { ...cur.list[clean], status: "valid" as const } } : cur.list
        const members = contactId ? cur.members?.map((m) => (m.contact_id === contactId ? { ...m, checked_in_at: null, visits: Math.max(0, (m.visits ?? 1) - (m.event_counts === false ? 0 : 1)) } : m)) : cur.members
        update({ ...cur, list, members, queue: cur.queue.filter((e) => e !== entry) })
        done = true
      } else if (navigator.onLine) {
        done = await undoScan(eventId, contactId ? { contactId } : { code: last.code }).catch(() => false)
        if (done) {
          if (!contactId && cur.list[clean]) update({ ...cur, list: { ...cur.list, [clean]: { ...cur.list[clean], status: "valid" } } })
          refresh()
        }
      }
      if (done) {
        setLast(null)
        recent.current = { code: "", at: 0 }
        doorChanged()
      } else setLast({ ...last, result: "error", message: t("door.screen.undoFailed"), member: undefined })
    })
  }

  useEffect(() => {
    if (!camera) return
    let stream: MediaStream | undefined
    let stop = false
    const canvas = document.createElement("canvas")
    ;(async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } })
      const v = video.current!
      v.srcObject = stream
      await v.play()
      const Native = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector
      const native = Native ? new Native({ formats: ["qr_code"] }) : null
      const jsQR = native ? null : (await import("jsqr")).default
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!
      while (!stop) {
        if (v.readyState >= 2) {
          let value: string | undefined
          let corners: Pt[] | undefined
          if (native) {
            const hit = (await native.detect(v))[0]
            value = hit?.rawValue
            corners = hit?.cornerPoints
          } else {
            canvas.width = v.videoWidth
            canvas.height = v.videoHeight
            ctx.drawImage(v, 0, 0)
            const hit = jsQR!(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
            value = hit?.data
            if (hit) corners = [hit.location.topLeftCorner, hit.location.topRightCorner, hit.location.bottomRightCorner, hit.location.bottomLeftCorner]
          }
          // Frame around the code it sees (video pixels; the overlay uses the same size + cropping)
          setFound(corners?.length ? { w: v.videoWidth, h: v.videoHeight, pts: corners.map((c) => `${c.x},${c.y}`).join(" ") } : null)
          if (value) submit(value)
        }
        await new Promise((r) => setTimeout(r, 200))
      }
    })().catch(() => toggleCamera(false))
    return () => {
      stop = true
      setFound(null)
      stream?.getTracks().forEach((tr) => tr.stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- submit is stable enough (refs + transition)
  }, [camera])

  const count = Object.keys(store.list).length
  const finished = !!last && (last.member ? last.member.result === "ok" : last.result === "ok")
  useEffect(() => {
    if (!finished) return
    const id = setInterval(() => setLeft((l) => l - 1), 1000)
    return () => clearInterval(id)
  }, [finished, last])
  if (finished && left <= 0) setLast(null)
  // Panel buttons, sized for thumbs.
  const big = "h-14 text-base"
  const back = (
    <Button type="button" size="lg" variant="ghost" className={big} onClick={() => setLast(null)}>
      {t("door.screen.back")}
    </Button>
  )
  const saleLink = saleHref && (
    <Button render={<Link href={saleHref} />} nativeButton={false} size="lg" variant="outline" className={cn(big, "flex-1")} onClick={() => setLast(null)}>
      {t("door.screen.newTicket")}
    </Button>
  )
  const doneActions = (
    <>
      <Button type="button" size="lg" variant="outline" className={big} disabled={pending} onClick={undo}>
        <UndoIcon /> {t("door.undo")}
      </Button>
      <Button type="button" size="lg" className={cn(big, "flex-1 bg-[var(--success)] text-white hover:bg-[var(--success)]/90")} onClick={() => setLast(null)}>
        {t("door.screen.next", { s: Math.max(left, 0) })}
      </Button>
    </>
  )
  const result = (() => {
    if (!last) return null
    const m = last.member
    if (m) {
      const canAdmit = m.result === "member" || m.result === "limit"
      return (
        <MemberCard
          t={t}
          m={m}
          actions={
            m.result === "ok" ? (
              doneActions
            ) : (m.result === "not_member" || m.result === "no_ticket") && m.contact_id ? (
              // Their card (server panel) has the next step: set a membership, or sell the ticket that fits it.
              <>
                {back}
                <Button render={<Link href={personHref(m.contact_id)} />} nativeButton={false} size="lg" className={cn(big, "flex-1")} onClick={() => setLast(null)}>
                  {t(m.result === "no_ticket" ? "door.screen.sellTicket" : "door.screen.addMembership")}
                </Button>
              </>
            ) : (
              <>
                {back}
                {canAdmit && (
                  <Button
                    type="button"
                    size="lg"
                    className={cn(big, "flex-1")}
                    variant={memberClear(m) ? "default" : "destructive"}
                    disabled={pending}
                    data-confirm={memberClear(m) ? undefined : "door.screen.confirmAnyway"}
                    onClick={() => admit(m.contact_id!, m.result === "limit")}
                  >
                    {pending ? t("door.member.admitting") : memberClear(m) ? t("door.member.admit") : t("door.member.override")}
                  </Button>
                )}
              </>
            )
          }
        />
      )
    }
    const time = last.at ? t.date(last.at, { timeStyle: "short" }) : t.date(new Date(), { timeStyle: "short" })
    const person = <PanelPerson name={last.holder ?? t("door.screen.noName")} meta={[last.type, last.code.toUpperCase()].filter(Boolean).join(" · ")} />
    if (last.result === "ok")
      return (
        <DoorPanel tone="ok" icon={<CheckIcon />} title={t("door.screen.in")} subtitle={t("door.screen.inAt", { time })} actions={doneActions}>
          {person}
        </DoorPanel>
      )
    if (last.result === "used")
      return (
        <DoorPanel tone="bad" icon={<XIcon />} title={t("door.screen.denied")} subtitle={t("door.screen.usedAt", { time })} actions={<>{back}{saleLink}</>}>
          {person}
        </DoorPanel>
      )
    return (
      <DoorPanel tone="bad" icon={<XIcon />} title={last.result === "error" ? t("tickets.scanResult.error") : t("door.screen.unknown")} subtitle={last.message} actions={<>{back}{saleLink}</>}>
        {person}
      </DoorPanel>
    )
  })()

  return (
    // Two columns only when the content area (not the window: the sidebar takes space) is wide enough for a row's name + button.
    <div className="@container">
    <div className="grid grid-cols-1 gap-4 @4xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] @4xl:items-start @4xl:gap-6">
      <div ref={root} className="grid min-w-0 gap-4">
        {tabs}
        {/* In a list tab the camera is only hidden, so it keeps running (switching back needs no restart). */}
        <div className={cn("relative overflow-hidden rounded-2xl border bg-black text-white", listView && "hidden")}>
          {camera ? (
            <>
              <video ref={video} muted playsInline className="aspect-[4/3] w-full object-cover" />
              {found && (
                <svg viewBox={`0 0 ${found.w} ${found.h}`} preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
                  <polygon points={found.pts} className="fill-white/20 stroke-white" strokeWidth={Math.max(found.w, found.h) / 100} strokeLinejoin="round" />
                </svg>
              )}
              <span className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-full bg-black/50 px-2.5 py-1 text-sm">
                <span className="size-2 rounded-full bg-[var(--success)]" /> {t("door.screen.cameraLive")}
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={() => toggleCamera(false)} className="absolute top-2 right-2 text-white hover:bg-white/15 hover:text-white">
                <CameraOffIcon /> {t("tickets.cameraOff")}
              </Button>
              <p className="absolute inset-x-0 bottom-3 text-center text-sm text-white/80">{members ? t("door.screen.hold") : t("door.screen.holdTicket")}</p>
            </>
          ) : (
            <div className="grid aspect-[16/9] place-items-center p-6 @4xl:aspect-[4/3]">
              <Button type="button" size="lg" variant="secondary" onClick={() => toggleCamera(true)} className="h-14 px-6 text-base">
                <CameraIcon /> {t("tickets.cameraOn")}
              </Button>
            </div>
          )}
        </div>
        <div className={cn("flex flex-wrap items-center gap-2 text-xs text-muted-foreground", listView && "hidden")}>
          {!online && (
            <span className="inline-flex items-center gap-1 rounded-full border border-destructive/40 px-2 py-0.5 text-destructive">
              <CloudOffIcon className="size-3.5" /> {t("tickets.offline")}
            </span>
          )}
          <span>
            {store.at ? t("tickets.listInfo", { count, time: t.date(store.at, { timeStyle: "short" }) }) : t("tickets.listLoading")}
            {store.queue.length > 0 && ` · ${t("tickets.queued", { count: store.queue.length })}`}
          </span>
          <Button type="button" size="xs" variant="ghost" onClick={() => sync().then(refresh)} aria-label={t("tickets.refreshList")}>
            <RefreshCwIcon />
          </Button>
          {syncNote && <span>{syncNote}</span>}
        </div>
        {side}
      </div>
      {/* Phones: the panel sits above the camera while it says something (a scan, a person, the Abendkasse). */}
      <div className={cn("min-w-0 @max-4xl:order-first @4xl:sticky @4xl:top-4", !result && !panel && "@max-4xl:hidden")}>{result ?? panel ?? idle}</div>
    </div>
    </div>
  )
}
