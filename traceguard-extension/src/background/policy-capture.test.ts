import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetDiagnosticsForTests, getSessionEvents, setDevMode } from '../lib/diagnostics';
import { capturePolicyText, type PolicyCaptureDeps } from './policy-capture';

beforeEach(() => {
    __resetDiagnosticsForTests();
    setDevMode(true);
});

const policyText = `Privacy Policy. ${'We collect your personal data to operate the service. '.repeat(30)}`;

function makeDeps(reply?: unknown): PolicyCaptureDeps {
    return {
        fetchPage: vi.fn(async () => (reply ?? { ok: false, reason: 'fetch-failed' })),
    } as PolicyCaptureDeps;
}

describe('capturePolicyText', () => {
    it('returns readable policy text from the first candidate', async () => {
        const deps = makeDeps({
            ok: true,
            url: 'https://example.com/privacy',
            title: 'Privacy Policy',
            text: policyText,
        });

        const result = await capturePolicyText(['https://example.com/privacy'], deps);

        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.url).toBe('https://example.com/privacy');
            expect(result.text).toContain('We collect your personal data');
        }
    });

    it('uses the next fetched candidate when the first is a soft 404', async () => {
        const deps = makeDeps();
        vi.mocked(deps.fetchPage)
            .mockResolvedValueOnce({ ok: false, reason: 'soft-404' })
            .mockResolvedValueOnce({
                ok: true,
                url: 'https://example.com/privacy-policy',
                title: 'Privacy Policy',
                text: policyText,
            });

        const result = await capturePolicyText(['https://example.com/privacy', 'https://example.com/privacy-policy'], deps);

        expect(result.ok).toBe(true);
        expect(deps.fetchPage).toHaveBeenCalledTimes(2);
    });

    it('reports no candidates without a fetch', async () => {
        const deps = makeDeps();

        const result = await capturePolicyText([], deps);

        expect(result).toEqual({ ok: false, reason: 'no-candidates', attempted: 0 });
        expect(deps.fetchPage).not.toHaveBeenCalled();
    });

    it('reports unreadable when every candidate fails validation', async () => {
        const deps = makeDeps({
            ok: true,
            url: 'https://example.com/privacy',
            title: 'Privacy',
            text: 'Too short.',
        });

        const result = await capturePolicyText(
            ['https://example.com/privacy', 'https://example.com/legal/privacy'],
            deps,
        );

        expect(result).toEqual({ ok: false, reason: 'unreadable', attempted: 2 });
        expect(deps.fetchPage).toHaveBeenCalledTimes(2);
    });

    it('never uses a tab fallback dependency', async () => {
        const openTab = vi.fn();
        const deps = {
            fetchPage: vi.fn(async () => ({ ok: false, reason: 'fetch-failed' })),
            openTab,
        } as unknown as PolicyCaptureDeps;

        await capturePolicyText(['https://example.com/privacy'], deps);

        expect(openTab).not.toHaveBeenCalled();
    });

    it('never fetches a private, plain-HTTP, or credential-bearing URL', async () => {
        const deps = makeDeps();

        const result = await capturePolicyText([
            'http://127.0.0.1/privacy',
            'http://example.com/privacy',
            'https://user:secret@example.com/privacy',
            'https://[fd00::1]/privacy',
        ], deps);

        expect(result).toEqual({ ok: false, reason: 'unreadable', attempted: 0 });
        expect(deps.fetchPage).not.toHaveBeenCalled();
        expect(getSessionEvents().filter(event => event.event === 'policy_candidate_blocked')).toHaveLength(4);
    });
});
