import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveKeyFromPassword, decryptData } from '../crypto';
import { logEvent } from '../diagnostics';
import {
    POLICY_REPORT_TTL_MS,
    findCachedPolicyReportByContent,
    readCachedPolicyReport,
    readCachedPolicyReports,
    saveCachedPolicyReport,
} from './policy-report-cache';
import type { PolicyReportResult } from './policy-report';

vi.mock('../diagnostics', () => ({ logEvent: vi.fn() }));

const report: PolicyReportResult = {
    status: 'provisional',
    score: 16,
    grade: 'E',
    evidence: ['We may share data with partners.'],
    points: [{
        caseId: 'data-shared',
        title: 'Your personal data is shared with third parties',
        topic: 'Data sharing',
        classification: 'bad',
        quote: 'We may share data with partners.',
    }],
    model: 'qwen3.5:4b',
    promptVersion: 'policy-report-v5',
    policyUrl: 'https://example.com/privacy',
    contentHash: 'a'.repeat(64),
    sentencesRead: 12,
    sentencesTotal: 14,
    generatedAt: 1_700_000_000_000,
};

async function unlock(): Promise<CryptoKey> {
    const key = await deriveKeyFromPassword('test-password', new Uint8Array(16));
    const raw = await crypto.subtle.exportKey('raw', key);
    const hex = Array.from(new Uint8Array(raw), byte => byte.toString(16).padStart(2, '0')).join('');
    await chrome.storage.session.set({ cryptoKeyHex: hex });
    return key;
}

async function storedStore(key: CryptoKey): Promise<{ reports: Record<string, unknown>; domains: Record<string, unknown> }> {
    const { localPolicyReports } = await chrome.storage.local.get('localPolicyReports');
    expect(typeof localPolicyReports).toBe('string');
    return (await decryptData(key, localPolicyReports as string)) as { reports: Record<string, unknown>; domains: Record<string, string> };
}

beforeEach(async () => {
    vi.clearAllMocks();
    await chrome.storage.local.clear();
    await chrome.storage.session.remove('cryptoKeyHex');
    await unlock();
});

describe('policy report cache', () => {
    it('returns a report saved for the same site', async () => {
        await saveCachedPolicyReport('example.com', report);
        expect(await readCachedPolicyReport('example.com')).toEqual(report);
    });

    it('keeps sites apart', async () => {
        await saveCachedPolicyReport('example.com', report);
        expect(await readCachedPolicyReport('other.example')).toBeNull();
    });

    it('stores the report encrypted, without the domain or score in plain text', async () => {
        await saveCachedPolicyReport('example.com', report);
        const { localPolicyReports } = await chrome.storage.local.get('localPolicyReports');
        expect(typeof localPolicyReports).toBe('string');
        expect(localPolicyReports as string).not.toContain('example.com');
        expect(localPolicyReports as string).not.toContain('"score"');
    });

    it('removes an unencrypted cache left by an older build', async () => {
        await chrome.storage.local.set({ localPolicyReports: { 'example.com': { report } } });

        expect(await readCachedPolicyReport('example.com')).toBeNull();
        expect(await chrome.storage.local.get('localPolicyReports')).toEqual({});
        expect(logEvent).toHaveBeenCalledWith('storage', 'warn', 'policy_report_cache_plaintext_removed', expect.any(String));
    });

    it('does not cache while the vault is locked', async () => {
        await chrome.storage.session.remove('cryptoKeyHex');
        await saveCachedPolicyReport('example.com', report);
        expect(await chrome.storage.local.get('localPolicyReports')).toEqual({});
        expect(await readCachedPolicyReport('example.com')).toBeNull();
    });

    it('ignores a report older than the time to live for a normal read', async () => {
        const now = Date.now();
        vi.spyOn(Date, 'now').mockReturnValue(now);
        await saveCachedPolicyReport('example.com', report);
        vi.spyOn(Date, 'now').mockReturnValue(now + POLICY_REPORT_TTL_MS + 1);

        expect(await readCachedPolicyReport('example.com')).toBeNull();
        vi.restoreAllMocks();
    });

    it('still finds an expired report by content, so unchanged text skips the model', async () => {
        const now = Date.now();
        vi.spyOn(Date, 'now').mockReturnValue(now);
        await saveCachedPolicyReport('example.com', report);
        vi.spyOn(Date, 'now').mockReturnValue(now + POLICY_REPORT_TTL_MS + 1);

        expect(await findCachedPolicyReportByContent(report.contentHash, report.model, report.promptVersion))
            .toEqual(report);
        vi.restoreAllMocks();
    });

    it('matches the content key on model and prompt version as well as text', async () => {
        await saveCachedPolicyReport('example.com', report);
        expect(await findCachedPolicyReportByContent(report.contentHash, 'qwen3.5:9b', report.promptVersion)).toBeNull();
        expect(await findCachedPolicyReportByContent(report.contentHash, report.model, 'policy-report-v4')).toBeNull();
    });

    it('stores one report when two sites serve the same policy text', async () => {
        const key = await unlock();
        await saveCachedPolicyReport('example.com', report);
        await saveCachedPolicyReport('other.example', {
            ...report,
            policyUrl: 'https://other.example/legal/privacy',
        });

        const store = await storedStore(key);
        expect(Object.keys(store.reports)).toHaveLength(1);
        expect(store.domains).toEqual({
            'example.com': { reportKey: expect.any(String), policyUrl: 'https://example.com/privacy' },
            'other.example': { reportKey: expect.any(String), policyUrl: 'https://other.example/legal/privacy' },
        });
        // The report is shared, but each site keeps its own policy address.
        expect(await readCachedPolicyReport('other.example')).toMatchObject({
            policyUrl: 'https://other.example/legal/privacy',
        });
    });

    it('replaces an earlier report for the same site when the text changed', async () => {
        await saveCachedPolicyReport('example.com', report);
        const newer = { ...report, score: 58, grade: 'C' as const, contentHash: 'e'.repeat(64) };
        await saveCachedPolicyReport('example.com', newer);

        expect((await readCachedPolicyReport('example.com'))?.score).toBe(58);
    });

    it('lists every fresh report by site, so a table can show all grades at once', async () => {
        const now = Date.now();
        vi.spyOn(Date, 'now').mockReturnValue(now);
        await saveCachedPolicyReport('stale.example', report);
        vi.spyOn(Date, 'now').mockReturnValue(now + POLICY_REPORT_TTL_MS + 1);
        await saveCachedPolicyReport('fresh.example', {
            ...report,
            grade: 'B' as const,
            contentHash: 'b'.repeat(64),
            policyUrl: 'https://fresh.example/privacy',
        });

        expect(await readCachedPolicyReports()).toEqual({
            'fresh.example': { ...report, grade: 'B', contentHash: 'b'.repeat(64), policyUrl: 'https://fresh.example/privacy' },
        });
        vi.restoreAllMocks();
    });

    it('returns null when storage is unavailable', async () => {
        vi.spyOn(chrome.storage.local, 'get').mockRejectedValueOnce(new Error('no storage'));
        expect(await readCachedPolicyReport('example.com')).toBeNull();
        expect(logEvent).toHaveBeenCalledWith('storage', 'warn', 'policy_report_cache_read_failed', expect.any(String), expect.anything());
    });

    it('logs a cache write failure instead of failing the report', async () => {
        vi.spyOn(chrome.storage.local, 'set').mockRejectedValueOnce(new Error('quota'));
        await saveCachedPolicyReport('example.com', report);
        expect(logEvent).toHaveBeenCalledWith('storage', 'warn', 'policy_report_cache_write_failed', expect.any(String), expect.anything());
    });
});
