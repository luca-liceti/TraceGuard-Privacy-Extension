import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SummaryRequest } from '../lib/ai/types';

const request: SummaryRequest = {
    subject: 'site',
    subjectName: 'example.com',
    facts: [{ label: 'Website Safety Score', value: '72 out of 100' }],
};

const sendMessage = chrome.runtime.sendMessage as unknown as {
    mockReset: () => void;
    mockResolvedValue: (value: unknown) => void;
};

beforeEach(() => {
    vi.clearAllMocks();
    sendMessage.mockReset();
});

describe('worker AI jobs', () => {
    it('creates the offscreen document and returns its summary', async () => {
        const entry = {
            status: 'done',
            factsKey: '[]',
            subject: 'site',
            subjectName: 'example.com',
            model: 'qwen3.5:0.8b',
            startedAt: 1000,
            generatedAt: 2000,
            text: 'The site is safe.',
        };
        sendMessage.mockResolvedValue({ ok: true, entry });

        const { startSummaryJob } = await import('./ai-jobs');
        const result = await startSummaryJob(request, 'qwen3.5:0.8b');

        expect(result).toEqual(entry);
        expect(chrome.offscreen.createDocument).toHaveBeenCalledWith(expect.objectContaining({
            url: 'src/offscreen/index.html',
            reasons: ['WORKERS'],
        }));
        expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'OFFSCREEN_SUMMARY',
            request,
            model: 'qwen3.5:0.8b',
        }));
    });

    it('sends the policy page to the offscreen document', async () => {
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
        sendMessage.mockResolvedValue({ ok: true, report });

        const { startPolicyReportJob } = await import('./ai-jobs');
        const page = {
            url: 'https://example.com/privacy-policy',
            title: 'Privacy Policy',
            text: 'We collect personal data. '.repeat(30),
        };
        const result = await startPolicyReportJob({
            domain: 'example.com',
            page,
            model: 'qwen3.5:9b',
        });

        expect(result).toEqual(report);
        expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'OFFSCREEN_POLICY',
            domain: 'example.com',
            page,
            model: 'qwen3.5:9b',
        }));
    });
});
