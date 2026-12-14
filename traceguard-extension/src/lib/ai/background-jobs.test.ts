import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveKeyFromPassword } from '../crypto';
import { preparePrivacyPolicyText } from './policy-text';
import { hashPolicyContent, POLICY_REPORT_PROMPT_VERSION, type PolicyReportResult } from './policy-report';
import { readCachedPolicyReport } from './policy-report-cache';

vi.mock('./policy-report', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./policy-report')>();
    return { ...actual, ratePrivacyPolicyLocally: vi.fn() };
});

import { ratePrivacyPolicyLocally } from './policy-report';
import { startPolicyReportJob } from './background-jobs';

const policyText = `Privacy Policy\n${'We collect personal data to provide our services. You may request deletion of your information. '.repeat(12)}`;

async function unlock(): Promise<void> {
    const key = await deriveKeyFromPassword('test-password', new Uint8Array(16));
    const raw = await crypto.subtle.exportKey('raw', key);
    const hex = Array.from(new Uint8Array(raw), byte => byte.toString(16).padStart(2, '0')).join('');
    await chrome.storage.session.set({ cryptoKeyHex: hex });
}

async function makeReport(domain: string): Promise<PolicyReportResult> {
    const prepared = preparePrivacyPolicyText({
        url: `https://${domain}/privacy`,
        title: 'Privacy Policy',
        text: policyText,
    });
    return {
        status: 'provisional',
        score: 58,
        grade: 'C',
        evidence: ['You may request deletion of your information.'],
        points: [{
            caseId: 'deletion-right',
            title: 'You can delete your account and your data',
            topic: 'Your rights',
            classification: 'good',
            quote: 'You may request deletion of your information.',
        }],
        model: 'qwen3.5:9b',
        promptVersion: POLICY_REPORT_PROMPT_VERSION,
        policyUrl: `https://${domain}/privacy`,
        contentHash: await hashPolicyContent(prepared.ok ? prepared.text : policyText),
        sentencesRead: 10,
        sentencesTotal: 10,
        generatedAt: Date.now(),
    };
}

beforeEach(async () => {
    vi.clearAllMocks();
    await chrome.storage.local.clear();
    await chrome.storage.session.remove('cryptoKeyHex');
    await unlock();
});

describe('policy report jobs', () => {
    it('reuses the report for the same policy text on another site without calling the model', async () => {
        const firstReport = await makeReport('first.example');
        vi.mocked(ratePrivacyPolicyLocally).mockResolvedValue(firstReport);

        const first = await startPolicyReportJob({
            domain: 'first.example',
            page: { url: 'https://first.example/privacy', title: 'Privacy Policy', text: policyText },
            model: 'qwen3.5:9b',
        });
        expect(first.score).toBe(58);
        expect(ratePrivacyPolicyLocally).toHaveBeenCalledTimes(1);

        // The second site serves the same policy text under its own URL.
        const second = await startPolicyReportJob({
            domain: 'second.example',
            page: { url: 'https://second.example/legal/privacy', title: 'Privacy', text: policyText },
            model: 'qwen3.5:9b',
        });

        expect(second.contentHash).toBe(firstReport.contentHash);
        expect(ratePrivacyPolicyLocally).toHaveBeenCalledTimes(1);
        expect(await readCachedPolicyReport('second.example')).toMatchObject({
            contentHash: firstReport.contentHash,
        });
    });

    it('runs the model again when the policy text changed', async () => {
        vi.mocked(ratePrivacyPolicyLocally).mockImplementation(async (input) => {
            const hash = await hashPolicyContent(input.text);
            return { ...(await makeReport('changed.example')), contentHash: hash };
        });

        await startPolicyReportJob({
            domain: 'changed.example',
            page: { url: 'https://changed.example/privacy', title: 'Privacy Policy', text: policyText },
            model: 'qwen3.5:9b',
        });
        await startPolicyReportJob({
            domain: 'changed.example',
            page: {
                url: 'https://changed.example/privacy',
                title: 'Privacy Policy',
                text: `${policyText} We also share data with advertising partners for measurement.`,
            },
            model: 'qwen3.5:9b',
        });

        expect(ratePrivacyPolicyLocally).toHaveBeenCalledTimes(2);
    });
});
