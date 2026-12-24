import { describe, it, expect } from 'vitest';
import {
    scoreUps,
    handoverBaseWeight,
    handoverReason,
    sensitivityBand,
    countByBand,
    buildHandovers,
    UPS_MIDPOINT,
    type Handover,
} from './ups';

const NOW = 1_800_000_000_000;

const handover = (overrides: Partial<Handover> = {}): Handover => ({
    fieldType: 'email',
    domain: 'example.com',
    dataGrade: 40,
    safetyGrade: 80,
    lastSeen: NOW,
    ...overrides,
});

describe('handoverBaseWeight', () => {
    it('costs nothing on a site good on both grades', () => {
        expect(handoverBaseWeight('email', 80, 80)).toBe(0);
        expect(handoverBaseWeight('creditCard', 60, 60)).toBe(0);
    });

    it('prices a weak data site even when its safety grade is good', () => {
        // email base 4 * (1 + (100 - 40) / 100) = 6.4
        expect(handoverBaseWeight('email', 40, 100)).toBeCloseTo(6.4, 10);
    });

    it('prices a weak safety site even when its data grade is good', () => {
        // phone base 5 * (1 + (100 - 20) / 100) = 9
        expect(handoverBaseWeight('phone', 90, 20)).toBeCloseTo(9, 10);
    });

    it('prices an unknown site as weak, at the middle of the range', () => {
        // card base 9 * 1.5 = 13.5
        expect(handoverBaseWeight('creditCard', null, null)).toBe(13.5);
        expect(handoverBaseWeight('creditCard', 50, 100)).toBe(13.5);
    });

    it('lets the trusted list remove a safety cost but never a data cost', () => {
        expect(handoverBaseWeight('phone', 90, 20, true)).toBe(0);
        expect(handoverBaseWeight('email', 40, 100, true)).toBeCloseTo(6.4, 10);
    });

    it('resolves aliases through the shared penalty table and scales with sensitivity', () => {
        expect(handoverBaseWeight('credit card', 0, 100)).toBe(18);
        expect(handoverBaseWeight('cvv', 0, 100)).toBe(18);
        expect(handoverBaseWeight('ssn', 0, 100)).toBe(20);
        expect(handoverBaseWeight('name', 0, 100)).toBe(2);
    });
});

describe('handoverReason', () => {
    it('names which grade made the handover cost something', () => {
        expect(handoverReason(40, 90)).toBe('data');
        expect(handoverReason(90, 40)).toBe('safety');
        expect(handoverReason(40, 40)).toBe('both');
        expect(handoverReason(90, 40, true)).toBe('data');
    });
});

describe('sensitivityBand', () => {
    it('bands field types by their penalty', () => {
        expect(sensitivityBand('ssn')).toBe('critical');
        expect(sensitivityBand('password')).toBe('critical');
        expect(sensitivityBand('phone')).toBe('high');
        expect(sensitivityBand('email')).toBe('medium');
        expect(sensitivityBand('securityCode')).toBe('medium');
        expect(sensitivityBand('username')).toBe('low');
        expect(sensitivityBand('name')).toBe('low');
    });
});

describe('scoreUps', () => {
    it('is a perfect score when nothing has been handed over', () => {
        const breakdown = scoreUps([]);
        expect(breakdown.score).toBe(100);
        expect(breakdown.total).toBe(0);
        expect(breakdown.openSites).toBe(0);
        expect(breakdown.contributions).toEqual([]);
    });

    it('applies the shrinking scale instead of subtraction', () => {
        // cost 6.4 -> 100 * 50 / 56.4 = 88.7 (not 100 - 6.4 = 93.6)
        const breakdown = scoreUps([handover()]);
        expect(breakdown.total).toBe(6.4);
        expect(breakdown.score).toBe(88.7);
    });

    it('never reaches zero no matter how many sites are open', () => {
        const many = Array.from({ length: 200 }, (_, i) =>
            handover({ domain: `site${i}.com`, dataGrade: 0, safetyGrade: 0 }));
        const breakdown = scoreUps(many);
        expect(breakdown.total).toBeGreaterThan(0);
        expect(breakdown.score).toBeGreaterThan(0);
        expect(breakdown.score).toBeLessThan(5);
        expect(breakdown.openSites).toBe(200);
        expect(breakdown.openHandovers).toBe(200);
    });

    it('scores a cost equal to the midpoint at 50', () => {
        const midpoint = Array.from({ length: 10 }, (_, i) =>
            handover({ domain: `site${i}.com`, fieldType: 'phone', dataGrade: 0, safetyGrade: 0 }));
        // 10 * 5 * 2 = 100, not 50; 5 sites give cost 50.
        expect(scoreUps(midpoint.slice(0, 5)).score).toBe(50);
    });

    it('gives nothing back for time passing', () => {
        const fresh = scoreUps([handover({ lastSeen: NOW })]);
        const old = scoreUps([handover({ lastSeen: NOW - 3650 * 24 * 60 * 60 * 1000 })]);
        expect(old.score).toBe(fresh.score);
    });

    it('does not charge for a good site', () => {
        const breakdown = scoreUps([handover({ dataGrade: 80, safetyGrade: 90 })]);
        expect(breakdown.score).toBe(100);
        expect(breakdown.contributions).toEqual([]);
    });

    it('gives back cost when a good grade changes to weak', () => {
        const weak = scoreUps([handover({ dataGrade: 40, safetyGrade: 90 })]);
        const good = scoreUps([handover({ dataGrade: 80, safetyGrade: 90 })]);
        expect(weak.score).toBeLessThan(good.score);
    });

    it('uses the most recent entry for the same field and site', () => {
        const breakdown = scoreUps([
            handover({ lastSeen: NOW - 10_000, dataGrade: 0, safetyGrade: 0 }),
            handover({ lastSeen: NOW, dataGrade: 40, safetyGrade: 80 }),
        ]);
        expect(breakdown.contributions).toHaveLength(1);
        expect(breakdown.total).toBe(6.4);
    });

    it('keeps different field types and sites as separate costs', () => {
        const breakdown = scoreUps([
            handover({ fieldType: 'email' }),
            handover({ fieldType: 'phone' }),
            handover({ domain: 'other.com' }),
        ]);
        expect(breakdown.openHandovers).toBe(3);
        expect(breakdown.openSites).toBe(2);
        // 6.4 + 8 + 6.4 = 20.8 -> 100 * 50 / 70.8 = 70.6
        expect(breakdown.total).toBe(20.8);
        expect(breakdown.score).toBe(70.6);
    });

    it('lists the most expensive handover first', () => {
        const breakdown = scoreUps([
            handover({ fieldType: 'name', domain: 'a.com' }),
            handover({ fieldType: 'ssn', domain: 'b.com', dataGrade: 0, safetyGrade: 100 }),
        ]);
        expect(breakdown.contributions[0].fieldType).toBe('ssn');
        expect(breakdown.contributions[0].domain).toBe('b.com');
    });

    it('reports the midpoint in the formula', () => {
        expect(UPS_MIDPOINT).toBe(50);
    });
});

describe('countByBand', () => {
    it('counts open exposures by sensitivity', () => {
        const breakdown = scoreUps([
            handover({ fieldType: 'creditCard', domain: 'a.com' }),
            handover({ fieldType: 'email', domain: 'b.com' }),
            handover({ fieldType: 'name', domain: 'c.com' }),
        ]);
        expect(countByBand(breakdown)).toEqual({ critical: 1, high: 0, medium: 1, low: 1 });
    });

    it('counts nothing when nothing is held', () => {
        expect(countByBand(scoreUps([]))).toEqual({ critical: 0, high: 0, medium: 0, low: 0 });
    });
});

describe('buildHandovers', () => {
    const grades = {
        'a.com': { safety: 90, data: 40 },
        'b.com': { safety: 80, data: 80 },
    };

    it('returns nothing for an empty record', () => {
        expect(buildHandovers({}, [])).toEqual([]);
        expect(buildHandovers(null, null)).toEqual([]);
    });

    it('prices every pair in the exposure map', () => {
        const handovers = buildHandovers(
            { email: ['a.com', 'b.com'] },
            [{ fieldType: 'email', site: 'a.com', timestamp: NOW, siteWSS: 88 }],
            grades,
        );
        expect(handovers).toHaveLength(2);
        expect(handovers.find((h) => h.domain === 'a.com')).toMatchObject({
            dataGrade: 40, safetyGrade: 90, lastSeen: NOW,
        });
    });

    it('counts an unknown site as having no grades, which price as weak', () => {
        const handovers = buildHandovers({ email: ['unknown.example'] }, []);
        expect(handovers[0]).toMatchObject({ dataGrade: null, safetyGrade: null });
        expect(scoreUps(handovers).score).toBeLessThan(100);
    });

    it('does not price a handover whose verdict is still pending', () => {
        const handovers = buildHandovers(
            { email: ['a.com'] },
            [{ fieldType: 'email', site: 'a.com', timestamp: NOW, siteWSS: 40, penaltyPending: true }],
            grades,
        );
        expect(handovers).toEqual([]);
    });

    it('still prices an exempt handover when the site is weak, because trust covers safety only', () => {
        const handovers = buildHandovers(
            { email: ['a.com'] },
            [{ fieldType: 'email', site: 'a.com', timestamp: NOW, siteWSS: 90, exempt: true }],
            grades,
        );
        expect(scoreUps(handovers).score).toBeLessThan(100);
    });

    it('clears every handover at a closed site', () => {
        const handovers = buildHandovers(
            { email: ['a.com'], phone: ['a.com'], name: ['b.com'] },
            [{ fieldType: 'email', site: 'a.com', timestamp: NOW }, { fieldType: 'phone', site: 'a.com', timestamp: NOW }],
            grades,
            { 'a.com': { closedAt: NOW + 1000 } },
        );
        expect(handovers.map((h) => h.domain)).toEqual(['b.com']);
    });

    it('starts a new cost when data is handed over after the closure mark', () => {
        const handovers = buildHandovers(
            { email: ['a.com'] },
            [{ fieldType: 'email', site: 'a.com', timestamp: NOW + 2000 }],
            grades,
            { 'a.com': { closedAt: NOW + 1000 } },
        );
        expect(handovers).toHaveLength(1);
        expect(scoreUps(handovers).score).toBeLessThan(100);
    });

    it('keeps a handover when only a request was marked sent', () => {
        const handovers = buildHandovers(
            { email: ['a.com'] },
            [{ fieldType: 'email', site: 'a.com', timestamp: NOW }],
            grades,
            { 'a.com': { requestSentAt: NOW + 1000 } },
        );
        expect(handovers).toHaveLength(1);
    });

    it('ignores malformed entries instead of inventing handovers', () => {
        const handovers = buildHandovers(
            { email: ['a.com', '', 42 as unknown as string] },
            [null as unknown as { fieldType: string; site: string }],
        );
        expect(handovers).toEqual([
            { fieldType: 'email', domain: 'a.com', dataGrade: null, safetyGrade: null, trustedForSafety: false, lastSeen: null },
        ]);
    });
});
