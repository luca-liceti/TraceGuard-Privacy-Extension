import type { PolicyReportResult } from '../lib/ai/policy-report';
import type { StoredSummary } from '../lib/ai/summary-store';
import type { SummaryRequest } from '../lib/ai/types';

let offscreenCreation: Promise<void> | null = null;

async function ensureOffscreen(): Promise<void> {
    if (offscreenCreation) return offscreenCreation;

    offscreenCreation = (async () => {
        try {
            await chrome.offscreen.createDocument({
                url: 'src/offscreen/index.html',
                reasons: ['WORKERS'],
                justification: 'Run local model summaries and policy reports after the popup or panel closes.',
            });
        } catch (error) {
            // A second create call races with the first one. The document is
            // already there, which is what this function is for.
            if (!/single offscreen|already exists/i.test(String(error))) throw error;
        }
    })();

    try {
        await offscreenCreation;
    } catch (error) {
        offscreenCreation = null;
        throw error;
    }
}

/** The offscreen page registers its listener on load; retry the first send. */
async function sendToOffscreen<T>(message: Record<string, unknown>): Promise<T> {
    await ensureOffscreen();
    let lastError: unknown;

    for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
            const response = await chrome.runtime.sendMessage(message) as T;
            if (response) return response;
            lastError = new Error('The local AI job document did not respond.');
        } catch (error) {
            lastError = error;
            if (!/Receiving end does not exist/i.test(error instanceof Error ? error.message : String(error))) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** The offscreen document owns the job; this only waits for its stored result. */
export async function startSummaryJob(request: SummaryRequest, model: string): Promise<StoredSummary> {
    const response = await sendToOffscreen<{ ok?: boolean; entry?: StoredSummary; error?: string }>({
        type: 'OFFSCREEN_SUMMARY',
        request,
        model,
    });
    if (!response?.entry) {
        throw new Error(response?.error || 'The local summary job did not return a result.');
    }
    return response.entry;
}

/** The offscreen document rates and caches the policy. */
export async function startPolicyReportJob(input: {
    domain: string;
    page: { url: string; title: string; text: string };
    model: string;
}): Promise<PolicyReportResult> {
    const response = await sendToOffscreen<{ ok?: boolean; report?: PolicyReportResult; error?: string }>({
        type: 'OFFSCREEN_POLICY',
        domain: input.domain,
        page: input.page,
        model: input.model,
    });
    if (!response?.ok || !response.report) {
        throw new Error(response?.error || 'The local policy report job did not return a result.');
    }
    return response.report;
}
