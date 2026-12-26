import { describe, expect, it } from 'vitest';
import { calculateDomainAgeScore, calculateFingerprintingScore, calculateSiteGrades, calculateTrackingScore, calculateWSS, domainAgeBand, DOMAIN_AGE_SCORES, explainWSS, isWeakGrade, MAX_DATA_WITHOUT_POLICY, MAX_SAFETY_UNVERIFIED_FORM, MAX_SAFETY_WITHOUT_HTTPS, MAX_WSS_WITHOUT_HTTPS, MAX_WSS_WITHOUT_POLICY, POLICY_MISSING_SCORE, POLICY_UNRATED_SCORE, siteGradesFor } from './scoring';
import type { ScoreBreakdown } from './types';

const perfect: ScoreBreakdown = {
    reputation: 100, tracking: 100, cookies: 100, fingerprinting: 100, input: 100, policy: 100,
};

describe('calculateWSS', () => {
    it('returns 100 and 0 for perfect and worst complete breakdowns', () => {
        expect(calculateWSS(perfect)).toBe(100);
        expect(calculateWSS({ ...perfect, reputation: 0, tracking: 0, cookies: 0, fingerprinting: 0, input: 0, policy: 0 })).toBe(0);
    });

    it('uses the documented 25/25/15/15/10/10 weights', () => {
        expect(calculateWSS({ ...perfect, reputation: 0, tracking: 0, cookies: 0, fingerprinting: 0, input: 0, policy: 0 })).toBe(0);
        expect(calculateWSS({ ...perfect, tracking: 0 })).toBe(75);
        expect(calculateWSS({ ...perfect, fingerprinting: 0 })).toBe(85);
        expect(calculateWSS({ ...perfect, policy: 0 })).toBe(90);
    });

    it('redistributes the policy weight when ToS;DR has no rating', () => {
        expect(calculateWSS({ ...perfect, policy: POLICY_UNRATED_SCORE })).toBe(100);
        expect(calculateWSS({ ...perfect, tracking: 0, policy: POLICY_UNRATED_SCORE })).toBe(72);
    });

    it('keeps a missing policy in the score as a red flag', () => {
        // No policy (25) must lower the score at full weight. Only the
        // "policy exists but is unrated" sentinel (50) is neutral and excluded.
        // The weighted total would be 93, so the cap is what stops a page with
        // no policy at all from reading as "Excellent".
        expect(calculateWSS({ ...perfect, policy: POLICY_MISSING_SCORE })).toBe(MAX_WSS_WITHOUT_POLICY);
        expect(calculateWSS({ ...perfect, policy: POLICY_MISSING_SCORE }))
            .toBeLessThan(calculateWSS({ ...perfect, policy: POLICY_UNRATED_SCORE }));
        expect(calculateWSS({ ...perfect, policy: POLICY_MISSING_SCORE }))
            .toBeLessThan(calculateWSS({ ...perfect, policy: 100 }));
    });

    it('caps plain HTTP pages even when every detector is perfect', () => {
        // Credentials typed into an unencrypted page are readable in transit,
        // so transport bounds the score independently of the detectors.
        expect(calculateWSS(perfect, { secure: false })).toBe(MAX_WSS_WITHOUT_HTTPS);
        expect(calculateWSS(perfect, { secure: true })).toBe(100);
        // A genuinely low score is never raised by a cap.
        const broken = { ...perfect, reputation: 0, tracking: 0, cookies: 0, fingerprinting: 0, input: 0, policy: 0 };
        expect(calculateWSS(broken, { secure: false })).toBe(calculateWSS(broken));
        expect(calculateWSS(broken)).toBe(0);
    });

    it('clamps invalid scores and treats missing legacy fingerprinting as neutral', () => {
        expect(calculateWSS({ ...perfect, reputation: 150, tracking: -1, fingerprinting: undefined })).toBe(68);
    });
});

/**
 * `explainWSS` is what a diagnostics bundle reports, so it has to agree with the
 * score the UI shows. These cases pin that agreement, including the policy
 * weight redistribution, which is the one place the arithmetic gets subtle.
 */
describe('explainWSS', () => {
    it('reports the weights and contributions behind a score', () => {
        const explanation = explainWSS({ ...perfect, tracking: 0 });

        expect(explanation.total).toBe(calculateWSS({ ...perfect, tracking: 0 }));
        expect(explanation.policyFallback).toBe(false);
        expect(explanation.weights.tracking).toBeCloseTo(0.25);
        expect(explanation.contributions.tracking).toBe(0);
        // Contributions sum to the total before rounding.
        const sum = Object.values(explanation.contributions).reduce((total, value) => total + value, 0);
        expect(sum).toBeCloseTo(explanation.total, 0);
    });

    it('flags the policy fallback and redistributes its weight', () => {
        const explanation = explainWSS({ ...perfect, policy: POLICY_UNRATED_SCORE });

        expect(explanation.policyFallback).toBe(true);
        expect(explanation.weights.policy).toBe(0);
        // The remaining weights scale up so the weights still sum to 100%.
        const weightSum = Object.values(explanation.weights).reduce((total, value) => total + value, 0);
        expect(weightSum).toBeCloseTo(1, 5);
        expect(explanation.total).toBe(100);
    });

    it('keeps the missing-policy score at full weight instead of excluding it', () => {
        const explanation = explainWSS({ ...perfect, policy: POLICY_MISSING_SCORE });

        expect(explanation.policyFallback).toBe(false);
        expect(explanation.weights.policy).toBeCloseTo(0.10);
        expect(explanation.contributions.policy).toBeCloseTo(2.5);
        expect(explanation.caps.policy).toBe(MAX_WSS_WITHOUT_POLICY);
        expect(explanation.caps.https).toBeNull();
        expect(explanation.total).toBe(MAX_WSS_WITHOUT_POLICY);
    });

    it('records both caps when the page is HTTP and has no policy', () => {
        const explanation = explainWSS({ ...perfect, policy: POLICY_MISSING_SCORE }, { secure: false });

        expect(explanation.caps).toEqual({ https: MAX_WSS_WITHOUT_HTTPS, policy: MAX_WSS_WITHOUT_POLICY });
        expect(explanation.total).toBe(MAX_WSS_WITHOUT_HTTPS);
    });

    it('agrees with calculateWSS for every combination of reputation and policy', () => {
        for (const reputation of [0, 45, 100]) {
            for (const policy of [POLICY_MISSING_SCORE, POLICY_UNRATED_SCORE, 70, 100]) {
                const breakdown = { ...perfect, reputation, tracking: 30, policy };
                expect(calculateWSS(breakdown)).toBe(explainWSS(breakdown).total);
            }
        }
    });
});

describe('calculateSiteGrades', () => {
    it('keeps the two grades separate instead of averaging them', () => {
        const grades = calculateSiteGrades({ ...perfect, reputation: 20, tracking: 100, policy: 80 });
        expect(grades.safety).toBeLessThan(60);
        expect(grades.data).toBeGreaterThan(80);
    });

    it('lowers only the data grade when the policy is poor', () => {
        const strong = calculateSiteGrades({ ...perfect, policy: 100 });
        const poor = calculateSiteGrades({ ...perfect, policy: 20 });
        expect(poor.safety).toBe(strong.safety);
        expect(poor.data).toBeLessThan(strong.data);
    });

    it('lowers only the safety grade on plain HTTP', () => {
        const secure = calculateSiteGrades(perfect, { secure: true });
        const insecure = calculateSiteGrades(perfect, { secure: false });
        expect(insecure.safety).toBe(MAX_SAFETY_WITHOUT_HTTPS);
        expect(insecure.data).toBe(secure.data);
    });

    it('does not let a site with a sensitive form and no rated policy read safe', () => {
        const grades = calculateSiteGrades({ ...perfect, input: 65, policy: POLICY_UNRATED_SCORE });
        expect(grades.safety).toBe(MAX_SAFETY_UNVERIFIED_FORM);
        const missing = calculateSiteGrades({ ...perfect, input: 65, policy: POLICY_MISSING_SCORE });
        expect(missing.safety).toBe(MAX_SAFETY_UNVERIFIED_FORM);
    });

    it('does not cap an ordinary email form as if it were a password form', () => {
        const grades = calculateSiteGrades({ ...perfect, input: 74, policy: POLICY_UNRATED_SCORE });
        expect(grades.safety).toBeGreaterThan(MAX_SAFETY_UNVERIFIED_FORM);
    });

    it('caps the data grade when there is no policy at all', () => {
        expect(calculateSiteGrades({ ...perfect, policy: POLICY_MISSING_SCORE }).data).toBe(MAX_DATA_WITHOUT_POLICY);
    });

    it('treats an unknown grade as weak and a grade at the line as good', () => {
        expect(isWeakGrade(null)).toBe(true);
        expect(isWeakGrade(undefined)).toBe(true);
        expect(isWeakGrade(59)).toBe(true);
        expect(isWeakGrade(60)).toBe(false);
    });

    it('derives grades for an older cached site without stored grades', () => {
        const grades = siteGradesFor({ breakdown: { ...perfect, tracking: 0 } });
        expect(grades.safety).toBe(100);
        expect(grades.data).toBeLessThan(100);
        expect(siteGradesFor(undefined)).toEqual({ safety: null, data: null });
    });
});

describe('domain age factor', () => {
    const NOW = Date.UTC(2026, 11, 26);
    const DAY = 24 * 60 * 60 * 1000;
    const monthsAgo = (months: number) => {
        const date = new Date(NOW);
        date.setUTCMonth(date.getUTCMonth() - months);
        return date.getTime();
    };

    it('maps a creation date to the four bands', () => {
        expect(calculateDomainAgeScore(NOW - 29 * DAY, NOW)).toBe(DOMAIN_AGE_SCORES.under30Days);
        expect(calculateDomainAgeScore(NOW - 30 * DAY, NOW)).toBe(DOMAIN_AGE_SCORES.under6Months);
        expect(calculateDomainAgeScore(monthsAgo(5), NOW)).toBe(DOMAIN_AGE_SCORES.under6Months);
        expect(calculateDomainAgeScore(monthsAgo(6), NOW)).toBe(DOMAIN_AGE_SCORES.under12Months);
        expect(calculateDomainAgeScore(monthsAgo(11), NOW)).toBe(DOMAIN_AGE_SCORES.under12Months);
        expect(calculateDomainAgeScore(monthsAgo(12), NOW)).toBe(DOMAIN_AGE_SCORES.yearOrMore);
        expect(calculateDomainAgeScore(monthsAgo(40), NOW)).toBe(DOMAIN_AGE_SCORES.yearOrMore);
    });

    it('clamps calendar month subtraction at month ends and leap days', () => {
        const marchEnd = Date.UTC(2026, 2, 31, 12);
        expect(calculateDomainAgeScore(Date.UTC(2025, 9, 1), marchEnd)).toBe(DOMAIN_AGE_SCORES.under6Months);
        expect(calculateDomainAgeScore(Date.UTC(2025, 8, 30), marchEnd)).toBe(DOMAIN_AGE_SCORES.under12Months);
        const leapDay = Date.UTC(2028, 1, 29, 12);
        expect(calculateDomainAgeScore(Date.UTC(2027, 1, 28), leapDay)).toBe(DOMAIN_AGE_SCORES.yearOrMore);
        expect(calculateDomainAgeScore(Date.UTC(2027, 2, 1), leapDay)).toBe(DOMAIN_AGE_SCORES.under12Months);
    });

    it('treats a missing, invalid, or future date as unknown', () => {
        expect(calculateDomainAgeScore(null, NOW)).toBeNull();
        expect(calculateDomainAgeScore(undefined, NOW)).toBeNull();
        expect(calculateDomainAgeScore(0, NOW)).toBeNull();
        expect(calculateDomainAgeScore(NaN, NOW)).toBeNull();
        expect(calculateDomainAgeScore(NOW + DAY, NOW)).toBeNull();
        expect(domainAgeBand(null)).toBe('unknown');
        expect(domainAgeBand(DOMAIN_AGE_SCORES.under30Days)).toBe('under-30-days');
    });

    it('lowers the safety grade by at most 12 points and leaves data grade alone', () => {
        const base = calculateSiteGrades(perfect);
        const young = calculateSiteGrades(perfect, { domainAgeScore: DOMAIN_AGE_SCORES.under30Days });
        expect(base.safety).toBe(100);
        expect(young.safety).toBe(88);
        expect(base.safety - young.safety).toBeLessThanOrEqual(12);
        expect(young.data).toBe(base.data);

        const midBase = calculateSiteGrades({ ...perfect, reputation: 60 });
        const midAged = calculateSiteGrades({ ...perfect, reputation: 60 }, { domainAgeScore: DOMAIN_AGE_SCORES.under30Days });
        expect(midBase.safety).toBe(76);
        expect(midAged.safety).toBe(68);
        expect(midAged.data).toBe(midBase.data);
    });

    it('uses the weighted factor for the middle bands and never raises the grade', () => {
        expect(calculateSiteGrades(perfect, { domainAgeScore: DOMAIN_AGE_SCORES.under12Months }).safety).toBe(96);
        expect(calculateSiteGrades({ ...perfect, reputation: 0 }, { domainAgeScore: DOMAIN_AGE_SCORES.yearOrMore }).safety).toBe(40);
        expect(calculateSiteGrades({ ...perfect, reputation: 0 }, { domainAgeScore: DOMAIN_AGE_SCORES.under30Days }).safety)
            .toBeLessThan(40);
    });

    it('keeps unknown age neutral and applies existing caps after the factor', () => {
        expect(calculateSiteGrades({ ...perfect, tracking: 10 }, { domainAgeScore: null }).safety).toBe(100);
        expect(calculateSiteGrades({ ...perfect, tracking: 10 }).safety).toBe(100);
        const insecure = calculateSiteGrades(perfect, { secure: false });
        expect(insecure.safety).toBe(MAX_SAFETY_WITHOUT_HTTPS);
        const insecureYoung = calculateSiteGrades(perfect, { secure: false, domainAgeScore: DOMAIN_AGE_SCORES.under30Days });
        expect(insecureYoung.safety).toBe(MAX_SAFETY_WITHOUT_HTTPS);
        const form = calculateSiteGrades(
            { ...perfect, input: 0, policy: POLICY_UNRATED_SCORE },
            { domainAgeScore: DOMAIN_AGE_SCORES.under30Days },
        );
        expect(form.safety).toBe(MAX_SAFETY_UNVERIFIED_FORM);
    });

    it('recalculates stored safety grades from domain registration facts', () => {
        const createdAt = NOW - 14 * DAY;
        const registration = { status: 'found' as const, createdAt, registrar: 'Example Registrar', checkedAt: NOW };
        const grades = siteGradesFor({
            breakdown: perfect,
            safetyGrade: 100,
            dataGrade: 100,
            secure: true,
            domainRegistration: registration,
        }, NOW);
        expect(grades).toEqual({ safety: 88, data: 100 });

        const unknownAge = siteGradesFor({
            breakdown: perfect,
            safetyGrade: 100,
            dataGrade: 100,
            secure: true,
            domainRegistration: { status: 'unavailable', createdAt: null, registrar: null, checkedAt: NOW },
        }, NOW);
        expect(unknownAge).toEqual({ safety: 100, data: 100 });
    });
});

describe('calculateFingerprintingScore', () => {
    it('penalizes detected techniques logarithmically', () => {
        expect(calculateFingerprintingScore([])).toBe(100);
        expect(calculateFingerprintingScore(['canvas'])).toBeLessThan(100);
        expect(calculateFingerprintingScore(['canvas', 'webgl', 'audio'])).toBeLessThan(calculateFingerprintingScore(['canvas']));
    });
});

describe('calculateTrackingScore', () => {
    it('scores a clean page at 100', () => {
        expect(calculateTrackingScore(0)).toBe(100);
    });

    it('penalizes more tracker domains with diminishing returns', () => {
        expect(calculateTrackingScore(1)).toBeLessThan(100);
        expect(calculateTrackingScore(5)).toBeLessThan(calculateTrackingScore(1));
        expect(calculateTrackingScore(20)).toBeLessThanOrEqual(calculateTrackingScore(5));
    });

    it('clamps to a valid 0-100 range for extreme inputs', () => {
        expect(calculateTrackingScore(-5)).toBe(100); // non-positive -> clean
        expect(calculateTrackingScore(Number.NaN)).toBe(100);
        const huge = calculateTrackingScore(1_000_000);
        expect(huge).toBeGreaterThanOrEqual(0);
        expect(huge).toBeLessThanOrEqual(100);
    });
});
