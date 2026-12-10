import { startPolicyReportJob, startSummaryJob } from '@/lib/ai/background-jobs';
import { offscreenPolicyMessageSchema, offscreenSummaryMessageSchema } from '@/lib/ai/job-messages';

/**
 * The offscreen document owns long local model jobs. The worker forwards a
 * validated request here, and this page keeps running after the popup or side
 * panel that asked for it closes.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return;

    if (message?.type === 'OFFSCREEN_SUMMARY') {
        const parsed = offscreenSummaryMessageSchema.safeParse(message);
        if (!parsed.success) {
            sendResponse({ ok: false, error: 'invalid-request' });
            return false;
        }
        startSummaryJob(parsed.data.request, parsed.data.model)
            .then((entry) => {
                if (entry.status === 'error') {
                    sendResponse({ ok: false, error: entry.error, entry });
                } else {
                    sendResponse({ ok: true, entry });
                }
            })
            .catch((error) => {
                const errorMessage = error instanceof Error ? error.message : String(error);
                sendResponse({ ok: false, error: errorMessage });
            });
        return true;
    }

    if (message?.type === 'OFFSCREEN_POLICY') {
        const parsed = offscreenPolicyMessageSchema.safeParse(message);
        if (!parsed.success) {
            sendResponse({ ok: false, error: 'invalid-request' });
            return false;
        }
        startPolicyReportJob({
            domain: parsed.data.domain,
            page: parsed.data.page,
            model: parsed.data.model,
        })
            .then((report) => sendResponse({ ok: true, report }))
            .catch((error) => {
                const errorMessage = error instanceof Error ? error.message : String(error);
                sendResponse({ ok: false, error: errorMessage });
            });
        return true;
    }

    return undefined;
});
