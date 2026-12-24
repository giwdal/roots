import { SubmitButton } from "@/components/submit-button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { getT } from "@/i18n/server"
import { requestLink } from "@/app/s/[site]/portal/actions"

/** Email → sign-in link for the member area. Used by /portal and the website's member-area block. */
export async function PortalLoginForm({ site, id = "p-email", intro, tab, event }: { site: string; id?: string; intro?: string | null; tab?: string; event?: string }) {
  const t = await getT()
  return (
    <form action={requestLink} className="grid gap-4">
      <input type="hidden" name="site" value={site} />
      {tab && <input type="hidden" name="tab" value={tab} />}
      {event && <input type="hidden" name="event_slug" value={event} />}
      <p className="whitespace-pre-line text-muted-foreground">{intro || t("portal.intro")}</p>
      <div className="grid gap-2">
        <Label htmlFor={id}>{t("portal.email")}</Label>
        <Input id={id} name="email" type="email" required autoComplete="email" />
      </div>
      <SubmitButton className="justify-self-start">{t("portal.sendLink")}</SubmitButton>
    </form>
  )
}
