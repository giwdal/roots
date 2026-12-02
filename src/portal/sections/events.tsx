import { Trash2Icon } from "lucide-react"
import { promoterAddGuests, promoterAddSlot, promoterDetails, promoterImage, promoterRemoveGuest, promoterRemoveSlot } from "@/app/s/[site]/portal/actions"
import { DateInput } from "@/components/date-input"
import { SubmitButton } from "@/components/submit-button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { myEvents, promoterView } from "@/events/access"
import { getT } from "@/i18n/server"
import { imageUrl } from "@/lib/images"
import { sitePath } from "@/lib/url"
import type { SectionProps } from "../sections"

// "Events": the events this person may work on (promoter access). Per event only what the team ticked: title and
// description, image, line-up, their guest list, numbers. Every form posts the event id; the action checks access again.
export async function EventsSection({ orgId, site, contact, tab }: SectionProps) {
  if (tab !== "events") return null
  const t = await getT()
  const list = await myEvents(orgId, contact.id)
  if (!list.length) return <p className="text-muted-foreground">{t("portal.events.none")}</p>
  const views = await Promise.all(list.map((a) => promoterView(orgId, a)))
  const hidden = (eventId: string) => (
    <>
      <input type="hidden" name="site" value={site} />
      <input type="hidden" name="tab" value="events" />
      <input type="hidden" name="event" value={eventId} />
    </>
  )
  return (
    <section className="grid gap-4">
      <h2 className="font-heading text-lg font-semibold">{t("portal.tabs.events")}</h2>
      {list.map((a, i) => {
        const ev = a.events
        const v = views[i]
        return (
          <article key={a.id} className="grid gap-5 rounded-xl border bg-card p-4">
            <header className="grid gap-1">
              <span className="flex flex-wrap items-center gap-2 font-medium">
                {ev.title}
                <Badge variant={ev.status === "published" ? "success" : "outline"}>{t(ev.status === "published" ? "portal.events.published" : "portal.events.draft")}</Badge>
              </span>
              <span className="text-sm text-muted-foreground">
                {t.date(ev.starts_at, { dateStyle: "full", timeStyle: "short" })}
                {ev.venue_name && ` · ${ev.venue_name}`}
                {ev.status === "published" && (
                  <>
                    {" · "}
                    <a className="link" href={sitePath(site, `/e/${ev.slug}`)} target="_blank" rel="noreferrer">
                      {t("portal.events.publicPage")}
                    </a>
                  </>
                )}
              </span>
            </header>

            {v.stats && (
              <dl className="grid grid-cols-3 gap-2 text-center">
                {(["sold", "checkedIn", "guests"] as const).map((k) => (
                  <div key={k} className="rounded-lg bg-muted px-2 py-2">
                    <dt className="text-xs text-muted-foreground">{t.dynamic(`portal.events.stats.${k}`)}</dt>
                    <dd className="text-lg font-semibold tabular-nums">{v.stats![k]}</dd>
                  </div>
                ))}
              </dl>
            )}

            {a.can_details && (
              <form action={promoterDetails} className="grid gap-3">
                {hidden(ev.id)}
                <div className="grid gap-2">
                  <Label htmlFor={`p-title-${a.id}`}>{t("portal.events.title")}</Label>
                  <Input id={`p-title-${a.id}`} name="title" defaultValue={ev.title} required maxLength={200} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`p-desc-${a.id}`}>{t("portal.events.description")}</Label>
                  <Textarea id={`p-desc-${a.id}`} name="description" defaultValue={ev.description ?? ""} rows={5} maxLength={20000} />
                </div>
                <SubmitButton className="justify-self-start">{t("portal.events.save")}</SubmitButton>
              </form>
            )}

            {a.can_image && (
              <form action={promoterImage} className="grid gap-3">
                {hidden(ev.id)}
                <Label htmlFor={`p-img-${a.id}`}>{t("portal.events.image")}</Label>
                {ev.image_path && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={imageUrl(ev.image_path)} alt="" className="max-h-56 w-auto justify-self-start rounded-lg border" />
                )}
                <Input id={`p-img-${a.id}`} name="file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" required />
                <SubmitButton variant="outline" className="justify-self-start">
                  {t("portal.events.upload")}
                </SubmitButton>
              </form>
            )}

            {a.can_lineup && (
              <div className="grid gap-3">
                <h3 className="text-sm font-medium">{t("portal.events.lineup")}</h3>
                {v.slots.length > 0 && (
                  <ul className="grid divide-y rounded-lg border">
                    {v.slots.map((s) => (
                      <li key={s.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                        <span className="w-14 shrink-0 tabular-nums text-muted-foreground">{t.date(s.starts_at, { timeStyle: "short" })}</span>
                        <span className="min-w-0 flex-1 truncate">{s.artists?.name ?? s.title}</span>
                        <form action={promoterRemoveSlot}>
                          {hidden(ev.id)}
                          <input type="hidden" name="slot" value={s.id} />
                          <SubmitButton size="icon" variant="ghost" aria-label={t("portal.events.remove")}>
                            <Trash2Icon />
                          </SubmitButton>
                        </form>
                      </li>
                    ))}
                  </ul>
                )}
                <form action={promoterAddSlot} className="flex flex-wrap items-end gap-2">
                  {hidden(ev.id)}
                  <div className="grid min-w-40 flex-1 gap-1">
                    <Label htmlFor={`p-slot-${a.id}`}>{t("portal.events.artist")}</Label>
                    <Input id={`p-slot-${a.id}`} name="title" required maxLength={200} />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor={`p-slot-at-${a.id}`}>{t("portal.events.time")}</Label>
                    <DateInput id={`p-slot-at-${a.id}`} name="starts_at" type="datetime-local" />
                  </div>
                  <SubmitButton variant="outline">{t("portal.events.add")}</SubmitButton>
                </form>
              </div>
            )}

            {a.can_guests && a.guest_lists && (
              <div className="grid gap-3">
                <h3 className="text-sm font-medium">
                  {a.guest_lists.name} · {a.guest_lists.quota ? t("portal.events.guestsOf", { count: v.guests.length, quota: a.guest_lists.quota }) : t("portal.events.guestsCount", { count: v.guests.length })}
                </h3>
                {v.guests.length > 0 && (
                  <ul className="grid divide-y rounded-lg border">
                    {v.guests.map((g) => (
                      <li key={g.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                        <span className="min-w-0 flex-1 truncate">{g.name}</span>
                        {g.guest_checkins.length ? (
                          <Badge variant="secondary">{t("portal.events.in")}</Badge>
                        ) : (
                          <form action={promoterRemoveGuest}>
                            {hidden(ev.id)}
                            <input type="hidden" name="entry" value={g.id} />
                            <SubmitButton size="icon" variant="ghost" aria-label={t("portal.events.remove")}>
                              <Trash2Icon />
                            </SubmitButton>
                          </form>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {(!a.guest_lists.quota || v.guests.length < a.guest_lists.quota) && (
                  <form action={promoterAddGuests} className="grid gap-2">
                    {hidden(ev.id)}
                    <Label htmlFor={`p-guests-${a.id}`}>{t("portal.events.addGuests")}</Label>
                    <Textarea id={`p-guests-${a.id}`} name="names" rows={3} required placeholder={t("portal.events.addGuestsPlaceholder")} />
                    <SubmitButton variant="outline" className="justify-self-start">
                      {t("portal.events.add")}
                    </SubmitButton>
                  </form>
                )}
              </div>
            )}
          </article>
        )
      })}
    </section>
  )
}
