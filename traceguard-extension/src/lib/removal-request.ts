/**
 * The prepared account deletion request.
 *
 * One owner for the message text and the mailto link, shared by the Footprint
 * account dialog and the Explorer prototype's removal drafts, so the two
 * cannot drift apart.
 */

export type RemovalTranslate = (key: string, options?: Record<string, unknown>) => string

const SAFE_EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

export function removalRequestSubject(t: RemovalTranslate): string {
    return t("Request to delete my personal data")
}

export function removalRequestBody(domain: string, t: RemovalTranslate): string {
    return [
        t("Hello,"),
        "",
        t("I would like to delete my account and the personal data you hold about me from {{domain}}. Please delete the data you are not required to keep, and tell me when this is done.", { domain }),
        "",
        t("Thank you."),
    ].join("\n")
}

/** The full request with a subject line, ready to paste into a contact form or email. */
export function removalRequestText(domain: string, t: RemovalTranslate): string {
    return [t("Subject: Request to delete my personal data"), "", removalRequestBody(domain, t)].join("\n")
}

/**
 * A mailto link addressed to the deletion contact with the request prepared.
 * Returns null for an address that is not a plain email, so the link can never
 * carry a header-injecting string.
 */
export function removalMailtoUrl(email: string, domain: string, t: RemovalTranslate): string | null {
    if (!SAFE_EMAIL.test(email)) return null
    const subject = encodeURIComponent(removalRequestSubject(t))
    const body = encodeURIComponent(removalRequestBody(domain, t))
    return `mailto:${email}?subject=${subject}&body=${body}`
}
