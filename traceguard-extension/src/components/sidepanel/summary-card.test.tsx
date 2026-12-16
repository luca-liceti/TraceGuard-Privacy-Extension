import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SummaryRequest } from '@/lib/ai/types';
import { SUMMARY_STORE_KEY, summaryFactsKey, summaryStoreKey, type StoredSummary } from '@/lib/ai/summary-store';
import i18n from '@/lib/i18n';

const mocks = vi.hoisted(() => ({
    settings: { enableLocalSummaries: false, localSummaryModel: 'qwen3.5:0.8b' },
}));

vi.mock('@/lib/useStorage', () => ({ useSettings: () => mocks.settings }));
vi.mock('@/lib/diagnostics', () => ({ logEvent: vi.fn() }));

import { SummaryCard } from './summary-card';

const request: SummaryRequest = {
    subject: 'site',
    subjectName: 'example.com',
    facts: [{ label: 'Website Safety Score', value: '72 out of 100' }],
};

const generatedAt = Date.now();
const doneEntry: StoredSummary = {
    status: 'done',
    factsKey: summaryFactsKey(request),
    subject: 'site',
    subjectName: 'example.com',
    model: 'qwen3.5:0.8b',
    startedAt: generatedAt - 1_000,
    generatedAt,
    text: 'The site has a score of 72 out of 100.',
};

const sendMessage = chrome.runtime.sendMessage as unknown as {
    mockReset: () => void;
    mockResolvedValue: (value: unknown) => void;
};

beforeEach(async () => {
    mocks.settings.enableLocalSummaries = false;
    sendMessage.mockReset();
    sendMessage.mockResolvedValue({});
    await chrome.storage.session.set({ [SUMMARY_STORE_KEY]: {} });
});

describe('SummaryCard', () => {
    it('is not rendered when the setting is off', () => {
        render(<SummaryCard request={request} />);
        expect(screen.queryByText('On-device summary')).not.toBeInTheDocument();
    });

    it('starts the summary in the worker and shows the stored result', async () => {
        mocks.settings.enableLocalSummaries = true;
        sendMessage.mockResolvedValue({ ok: true, entry: doneEntry });
        render(<SummaryCard request={request} />);

        expect(screen.getByText('Uses stored findings and browsing patterns. Checks for invented details. Runs only through Ollama on this device. Form entries mean typing began, not that data was submitted.')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Create summary' }));
        await waitFor(() => expect(screen.getByText('The site has a score of 72 out of 100.')).toBeInTheDocument());
        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
            type: 'START_SUMMARY',
            request,
            model: 'qwen3.5:0.8b',
        });
        expect(screen.getByText(i18n.t('Model: {{model}} · {{time}}', {
            model: 'qwen3.5:0.8b',
            time: new Date(doneEntry.generatedAt!).toLocaleString(i18n.language, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
            }),
        }))).toBeInTheDocument();
    });

    it('shows a summary already stored by another surface', async () => {
        mocks.settings.enableLocalSummaries = true;
        await chrome.storage.session.set({
            [SUMMARY_STORE_KEY]: { [summaryStoreKey(request)]: doneEntry },
        });

        render(<SummaryCard request={request} />);

        expect(await screen.findByText('The site has a score of 72 out of 100.')).toBeInTheDocument();
        expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    });

    it('shows a summary that arrives while it is open', async () => {
        mocks.settings.enableLocalSummaries = true;
        render(<SummaryCard request={request} />);

        expect(screen.getByRole('button', { name: 'Create summary' })).toBeInTheDocument();
        await chrome.storage.session.set({
            [SUMMARY_STORE_KEY]: { [summaryStoreKey(request)]: doneEntry },
        });

        expect(await screen.findByText('The site has a score of 72 out of 100.')).toBeInTheDocument();
        expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    });

    it('lets the user retry after a worker stopped mid-job', async () => {
        mocks.settings.enableLocalSummaries = true;
        await chrome.storage.session.set({
            [SUMMARY_STORE_KEY]: {
                [summaryStoreKey(request)]: {
                    ...doneEntry,
                    status: 'running',
                    startedAt: Date.now() - 60 * 60 * 1000,
                    generatedAt: undefined,
                    text: undefined,
                },
            },
        });

        render(<SummaryCard request={request} />);

        expect(await screen.findByRole('button', { name: 'Create summary' })).toBeEnabled();
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('shows the provider error and does not display failed output', async () => {
        mocks.settings.enableLocalSummaries = true;
        sendMessage.mockResolvedValue({
            ok: false,
            error: 'The generated summary was discarded.',
        });
        render(<SummaryCard request={request} />);

        fireEvent.click(screen.getByRole('button', { name: 'Create summary' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('The generated summary was discarded.');
    });
});
