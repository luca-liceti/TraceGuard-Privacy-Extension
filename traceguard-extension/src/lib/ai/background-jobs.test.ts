import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SummaryRequest } from './types';

const mocks = vi.hoisted(() => ({
    summarize: vi.fn(),
    ratePolicy: vi.fn(),
    savePolicy: vi.fn(),
}));

vi.mock('./ollama', () => ({ summarizeWithOllama: mocks.summarize }));
vi.mock('./policy-report', () => ({ ratePrivacyPolicyLocally: mocks.ratePolicy }));
vi.mock('./policy-report-cache', () => ({ saveCachedPolicyReport: mocks.savePolicy }));

import { startPolicyReportJob, startSummaryJob } from './background-jobs';
import { readStoredSummary, summaryStoreKey } from './summary-store';

const request: SummaryRequest = {
    subject: 'site',
    subjectName: 'example.com',
    facts: [{ label: 'Website Safety Score', value: '72 out of 100' }],
};

const policyPage = {
    url: 'https://example.com/privacy-policy',
    title: 'Privacy Policy',
    text: 'We collect personal data. '.repeat(30),
};

const report = {
    status: 'provisional',
    score: 16,
    grade: 'E',
    summary: '',
    evidence: [],
    points: [],
    model: 'qwen3.5:9b',
    promptVersion: 'policy-report-v4',
    generatedAt: 1000,
};

beforeEach(() => {
    vi.clearAllMocks();
});

describe('startSummaryJob', () => {
    it('stores the running state, then the result', async () => {
        mocks.summarize.mockResolvedValue({
            text: 'The site is safe.',
            model: 'qwen3.5:0.8b',
            generatedAt: 2000,
        });

        const result = await startSummaryJob(request, 'qwen3.5:0.8b');

        expect(result).toMatchObject({
            status: 'done',
            text: 'The site is safe.',
            model: 'qwen3.5:0.8b',
            generatedAt: 2000,
        });
        const stored = await readStoredSummary(summaryStoreKey(request));
        expect(stored).toMatchObject({ status: 'done', text: 'The site is safe.' });
    });

    it('stores a failed result instead of leaving it running', async () => {
        mocks.summarize.mockRejectedValue(new Error('The generated summary was discarded.'));

        const result = await startSummaryJob(request, 'qwen3.5:0.8b');

        expect(result).toMatchObject({
            status: 'error',
            error: 'The generated summary was discarded.',
        });
        const stored = await readStoredSummary(summaryStoreKey(request));
        expect(stored).toMatchObject({ status: 'error' });
    });

    it('shares one running job for the same subject', async () => {
        let finish!: (value: unknown) => void;
        mocks.summarize.mockReturnValue(new Promise((resolve) => {
            finish = resolve;
        }));
        const dedupeRequest = { ...request, subjectName: 'dedupe.example' };

        const first = startSummaryJob(dedupeRequest, 'qwen3.5:0.8b');
        const second = startSummaryJob(dedupeRequest, 'qwen3.5:0.8b');

        expect(first).toBe(second);
        await vi.waitFor(() => expect(mocks.summarize).toHaveBeenCalledTimes(1));

        finish({ text: 'One result.', model: 'qwen3.5:0.8b', generatedAt: 2000 });
        await first;
    });
});

describe('startPolicyReportJob', () => {
    it('rates the page and writes the shared cache', async () => {
        mocks.ratePolicy.mockResolvedValue(report);

        const result = await startPolicyReportJob({
            domain: 'example.com',
            page: policyPage,
            model: 'qwen3.5:9b',
        });

        expect(result).toBe(report);
        expect(mocks.ratePolicy).toHaveBeenCalledWith({ ...policyPage, model: 'qwen3.5:9b' });
        expect(mocks.savePolicy).toHaveBeenCalledWith('example.com', report);
    });

    it('shares one running job for the same domain', async () => {
        let finish!: (value: unknown) => void;
        mocks.ratePolicy.mockReturnValue(new Promise((resolve) => {
            finish = resolve;
        }));

        const input = { domain: 'dedupe.example', page: policyPage, model: 'qwen3.5:9b' };
        const first = startPolicyReportJob(input);
        const second = startPolicyReportJob(input);

        expect(first).toBe(second);
        expect(mocks.ratePolicy).toHaveBeenCalledTimes(1);

        finish(report);
        await first;
    });
});
