import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import '@/lib/i18n';
import {
    SUMMARY_JOB_STALE_MS,
    SUMMARY_STORE_KEY,
    summaryFactsKey,
    summaryStoreKey,
    type StoredSummary,
} from '@/lib/ai/summary-store';
import type { SummaryRequest } from '@/lib/ai/types';
import { PopupSummary } from './PopupSummary';

const request: SummaryRequest = {
    subject: 'site',
    subjectName: 'example.com',
    facts: [{ label: 'Website Safety Score', value: '72 out of 100' }],
};

const now = Date.now();
const doneEntry: StoredSummary = {
    status: 'done',
    factsKey: summaryFactsKey(request),
    subject: 'site',
    subjectName: 'example.com',
    model: 'qwen3.5:0.8b',
    startedAt: now - 1_000,
    generatedAt: now,
    text: 'The site has a score of 72 out of 100.',
};

async function store(entry: StoredSummary) {
    await chrome.storage.session.set({
        [SUMMARY_STORE_KEY]: { [summaryStoreKey(request)]: entry },
    });
}

beforeEach(async () => {
    await chrome.storage.session.set({ [SUMMARY_STORE_KEY]: {} });
});

describe('PopupSummary', () => {
    it('shows the stored summary read-only', async () => {
        await store(doneEntry);

        render(<PopupSummary request={request} />);

        expect(await screen.findByText('The site has a score of 72 out of 100.')).toBeInTheDocument();
        expect(screen.getByText('Summary')).toBeInTheDocument();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('shows that a job is running', async () => {
        await store({ ...doneEntry, status: 'running', generatedAt: undefined, text: undefined });

        render(<PopupSummary request={request} />);

        expect(await screen.findByRole('status')).toHaveTextContent('Creating summary');
    });

    it('shows the error from a failed job', async () => {
        await store({
            ...doneEntry,
            status: 'error',
            generatedAt: undefined,
            text: undefined,
            error: 'The generated summary was discarded.',
        });

        render(<PopupSummary request={request} />);

        expect(await screen.findByRole('alert')).toHaveTextContent('The generated summary was discarded.');
    });

    it('stops showing a running state after a worker stops', async () => {
        await store({
            ...doneEntry,
            status: 'running',
            startedAt: Date.now() - SUMMARY_JOB_STALE_MS - 1_000,
            generatedAt: undefined,
            text: undefined,
        });

        render(<PopupSummary request={request} />);

        expect(await screen.findByText('The summary did not finish. Open the side panel to try again.')).toBeInTheDocument();
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('hides a summary made from older facts', async () => {
        await store({ ...doneEntry, factsKey: '[]' });

        const { container } = render(<PopupSummary request={request} />);

        await waitFor(() => expect(container).toBeEmptyDOMElement());
        expect(container).toBeEmptyDOMElement();
    });
});
