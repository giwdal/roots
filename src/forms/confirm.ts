// Pure (no server code) so node --test can import it: what a form's double opt-in mail is made of.
export type ConfirmMail = { template_id: string } | { subject: string; body: string }

/** The form's double opt-in mail (settings.confirm): a template or the quick reply; null = the form doesn't ask for confirmation. */
export const confirmOf = (settings: unknown): ConfirmMail | null => {
  const c = (settings as { confirm?: { template_id?: string; subject?: string; body?: string } } | null)?.confirm
  if (c?.template_id) return { template_id: c.template_id }
  return c?.subject?.trim() && c?.body?.trim() ? { subject: c.subject, body: c.body } : null
}

export const CONFIRM_PLACEHOLDERS = ["first_name", "last_name", "name", "email", "org", "form", "answers", "confirm_button", "confirm_link"]
/** The thank-you mail has the same values, minus the confirmation link. */
export const FORM_PLACEHOLDERS = CONFIRM_PLACEHOLDERS.filter((p) => !p.startsWith("confirm_"))

/** The thank-you mail after submitting goes out unless the form switched it off (settings.reply_off). */
export const sendsThanks = (settings: unknown) => (settings as { reply_off?: boolean } | null)?.reply_off !== true

/** A confirmation template without the link would leave submissions pending forever. */
export const confirmProblem = (t: { body: string } | null): "forms.confirmNeedsLink" | null => (t && !/\{confirm_(button|link)\}/.test(t.body) ? "forms.confirmNeedsLink" : null)
