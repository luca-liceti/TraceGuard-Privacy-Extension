/**
 * Read a policy page the user did not open.
 *
 * Fetch candidates in the extension service worker using existing host
 * permissions and without cookies or other site credentials. Extract policy
 * text from static HTML without running scripts.
 *
 * This module never opens a tab. A page-supplied link must not make the browser
 * load an arbitrary URL in the user's normal session with cookies attached. If
 * the fetch cannot produce usable text, the report is not created and the user
 * gets the capture reason instead.
 */

import { logEvent } from '../lib/diagnostics';
import { preparePrivacyPolicyText } from '../lib/ai/policy-text';
import { isAllowedPolicyUrl } from '../lib/policy-links';

export const MAX_CAPTURE_ATTEMPTS = 4;
export const CAPTURE_TIMEOUT_MS = 12_000;
/** Matches the minimum the policy text validator will accept. */
export const MIN_CAPTURE_TEXT_CHARS = 500;

export interface PolicyPageReply {
    ok?: boolean;
    url?: string;
    title?: string;
    text?: string;
    reason?: string;
}

export interface PolicyCaptureDeps {
    /** Fetch candidate HTML without site credentials, with a bounded response body. */
    fetchPage(url: string, timeoutMs: number): Promise<PolicyPageReply>;
}

export type PolicyCaptureResult =
    | { ok: true; url: string; title: string; text: string; attempted: number }
    | { ok: false; reason: 'no-candidates' | 'unreadable'; attempted: number };

function prepareUsablePolicyReply(reply: PolicyPageReply): { url: string; title: string; text: string } | null {
    if (!reply.ok || !reply.url || !reply.title || !reply.text) return null;
    const prepared = preparePrivacyPolicyText({ url: reply.url, title: reply.title, text: reply.text });
    if (!prepared.ok || prepared.text.length < MIN_CAPTURE_TEXT_CHARS) return null;
    return { url: reply.url, title: reply.title, text: prepared.text };
}

/**
 * Fetch candidates in order. A soft 404 or consent page is rejected by the same
 * text checks used for the on-page path.
 */
export async function capturePolicyText(
    candidates: readonly string[],
    deps: PolicyCaptureDeps,
    options: { maxAttempts?: number; timeoutMs?: number } = {},
): Promise<PolicyCaptureResult> {
    const maxAttempts = options.maxAttempts ?? MAX_CAPTURE_ATTEMPTS;
    const timeoutMs = options.timeoutMs ?? CAPTURE_TIMEOUT_MS;
    const ordered = [...new Set(candidates)].slice(0, maxAttempts);

    if (ordered.length === 0) return { ok: false, reason: 'no-candidates', attempted: 0 };

    let attempted = 0;
    for (const [index, candidate] of ordered.entries()) {
        if (!isAllowedPolicyUrl(candidate)) {
            logEvent('background', 'warn', 'policy_candidate_blocked', 'Blocked a policy URL that is not a public HTTPS page', {
                host: (() => {
                    try { return new URL(candidate).hostname; } catch { return 'invalid'; }
                })(),
            });
            continue;
        }
        attempted = index + 1;
        let reply: PolicyPageReply = { ok: false, reason: 'not-read' };
        try {
            reply = await deps.fetchPage(candidate, timeoutMs);
        } catch (error) {
            logEvent('background', 'warn', 'policy_fetch_unexpected_failed', 'A policy fetch failed unexpectedly', {
                error: error instanceof Error ? error.message : String(error),
            });
        }
        const prepared = prepareUsablePolicyReply(reply);
        if (prepared) {
            return { ok: true, ...prepared, attempted };
        }
    }

    return { ok: false, reason: 'unreadable', attempted };
}
