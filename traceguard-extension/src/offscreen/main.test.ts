import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SummaryRequest } from '@/lib/ai/types';

const mocks = vi.hoisted(() => ({
    summarize: vi.fn(),
    ratePolicy: vi.fn(),
}));

vi.mock('@/lib/ai/ollama', () => ({ summarizeWithOllama: mocks.summarize }));
vi.mock('@/lib/ai/policy-report', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/ai/policy-report')>();
    return { ...actual, ratePrivacyPolicyLocally: mocks.ratePolicy };
});
vi.mock('@/lib/diagnostics', () => ({ logEvent: vi.fn() }));

import { exportKey, generateAesKey } from '@/lib/crypto';
import { readCachedPolicyReport } from '@/lib/ai/policy-report-cache';
import { readStoredSummary, summaryStoreKey } from '@/lib/ai/summary-store';

const request: SummaryRequest = {
    subject: 'site',
    subjectName: 'offscreen.example',
    facts: [{ label: 'Website Safety Score', value: '72 out of 100' }],
};

const report = {
    status: 'provisional',
    score: 16,
    grade: 'E',
    evidence: [],
    points: [],
    model: 'qwen3.5:9b',
    promptVersion: 'policy-report-v5',
    policyUrl: 'https://example.com/privacy-policy',
    contentHash: 'f'.repeat(64),
    sentencesRead: 10,
    sentencesTotal: 10,
    generatedAt: 1000,
};

type OffscreenListener = (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
) => boolean | undefined;

let listener: OffscreenListener;

beforeAll(async () => {
    const addListener = chrome.runtime.onMessage.addListener as unknown as { mock: { calls: unknown[][] } };
    await import('./main');
    listener = addListener.mock.calls[0][0] as OffscreenListener;
});

beforeEach(async () => {
    vi.clearAllMocks();
    await chrome.storage.local.clear();
    await chrome.storage.session.remove(['localSummaries', 'cryptoKeyHex']);
    const key = await generateAesKey();
    await chrome.storage.session.set({ localSummaries: {}, cryptoKeyHex: await exportKey(key) });
});

describe('offscreen AI jobs', () => {
    it('finishes a summary after the sender stops waiting for the reply', async () => {
        mocks.summarize.mockResolvedValue({
            text: 'The site is safe.',
            model: 'qwen3.5:0.8b',
            generatedAt: 2000,
        });
        const sendResponse = vi.fn();

        const keepChannelOpen = listener(
            { type: 'OFFSCREEN_SUMMARY', request, model: 'qwen3.5:0.8b' },
            { id: chrome.runtime.id } as chrome.runtime.MessageSender,
            sendResponse,
        );

        expect(keepChannelOpen).toBe(true);
        // The popup is gone: nobody waits for sendResponse. The job still writes
        // its final state to the shared store.
        await vi.waitFor(async () => {
            expect(await readStoredSummary(summaryStoreKey(request))).toMatchObject({
                status: 'done',
                text: 'The site is safe.',
            });
        });
    });

    it('finishes a policy report after the sender stops waiting for the reply', async () => {
        mocks.ratePolicy.mockResolvedValue(report);
        const sendResponse = vi.fn();
        const page = {
            url: 'https://example.com/privacy-policy',
            title: 'Privacy Policy',
            text: 'We collect personal data. '.repeat(30),
        };

        const keepChannelOpen = listener(
            { type: 'OFFSCREEN_POLICY', domain: 'example.com', page, model: 'qwen3.5:9b' },
            { id: chrome.runtime.id } as chrome.runtime.MessageSender,
            sendResponse,
        );

        expect(keepChannelOpen).toBe(true);
        await vi.waitFor(async () => {
            expect(await readCachedPolicyReport('example.com')).toMatchObject({
                grade: 'E',
                score: 16,
            });
        });
    });
});
