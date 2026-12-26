import {
    calculateDomainAgeScore,
    calculateFingerprintingScore,
    calculateSiteGrades,
    calculateTrackingScore,
    calculateWSS,
    type WssContext,
} from './scoring';
import { pickDomainRegistration } from './domain-registration';
import { isStoppedBeforeLoading } from './tracker-status';
import type {
    CookieDetail,
    EnrichedDetectionDetails,
    FingerprintingDetail,
    SiteRiskData,
    TrackerDetail,
} from './types';

/**
 * Merge a fresh page analysis into the site's cached record.
 *
 * The cache is site-first: visiting a clean privacy page must not erase the
 * trackers, cookies, fingerprinting, or form requests already seen on another
 * page of the same site. Trackers, cookies, and fingerprinting techniques are
 * unioned, form types are unioned, and the worst form score is kept. Headers
 * and network requests still describe the latest page. Grades are recomputed
 * from the merged evidence so the cache, side panel, and dashboard agree.
 */

function uniqueAppend<T>(existing: T[], incoming: T[], key: (item: T) => string, limit: number): T[] {
    const seen = new Set<string>();
    const merged: T[] = [];
    for (const item of [...existing, ...incoming]) {
        const id = key(item);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        merged.push(item);
        if (merged.length >= limit) break;
    }
    return merged;
}

function sumCategories(items: Array<{ category?: string | null }>): Record<string, number> {
    const byCategory: Record<string, number> = {};
    for (const item of items) {
        const category = item.category || 'unknown';
        byCategory[category] = (byCategory[category] || 0) + 1;
    }
    return byCategory;
}

/** Same logarithmic curve as the page analyzer, over stored cookie details. */
export function calculateEnrichedCookieScore(cookies: CookieDetail[]): number {
    const weighted = cookies.reduce((sum, cookie) => {
        const weight = Number.isFinite(cookie.invasivenessWeight) ? cookie.invasivenessWeight : 0;
        return sum + Math.max(0, weight);
    }, 0);
    if (weighted <= 0) return 100;
    return Math.max(0, Math.round(100 - 12 * Math.log2(weighted + 1)));
}

type PolicyDetail = NonNullable<NonNullable<SiteRiskData['detectionDetails']>['policy']>;

function choosePolicy(existing: SiteRiskData | undefined, incoming: SiteRiskData): {
    score: number;
    policy: PolicyDetail | undefined;
} {
    const existingPolicy = existing?.detectionDetails?.policy;
    const incomingPolicy = incoming.detectionDetails?.policy;
    const existingScore = existingPolicy
        ? (typeof existingPolicy.score === 'number' && Number.isFinite(existingPolicy.score)
            ? existingPolicy.score
            : existing?.breakdown?.policy)
        : undefined;
    const incomingScore = typeof incomingPolicy?.score === 'number' && Number.isFinite(incomingPolicy.score)
        ? incomingPolicy.score
        : incoming.breakdown?.policy;
    const existingRated = existingPolicy?.source === 'tosdr' && Boolean(existingPolicy?.grade);
    const incomingRated = incomingPolicy?.source === 'tosdr' && Boolean(incomingPolicy?.grade);

    if (existingRated && !incomingRated && typeof existingScore === 'number') {
        return { score: existingScore, policy: existingPolicy };
    }
    if (incomingRated) {
        return { score: typeof incomingScore === 'number' ? incomingScore : 50, policy: incomingPolicy };
    }
    const ex = typeof existingScore === 'number' ? existingScore : -1;
    const inc = typeof incomingScore === 'number' ? incomingScore : -1;
    if (existingPolicy && ex > inc) return { score: ex, policy: existingPolicy };
    return { score: inc >= 0 ? inc : 50, policy: incomingPolicy ?? existingPolicy };
}

export function mergeSiteObservation(
    existing: SiteRiskData | undefined,
    incoming: SiteRiskData,
    now: number = Date.now(),
): SiteRiskData {
    if (!existing) return incoming;

    const existingEnriched = existing.enrichedDetails;
    const incomingEnriched = incoming.enrichedDetails;

    // ── Trackers ──────────────────────────────────────────────────────────
    const trackers = uniqueAppend<TrackerDetail>(
        existingEnriched?.trackers?.items ?? [],
        incomingEnriched?.trackers?.items ?? [],
        (tracker) => tracker.domain || tracker.url || `${tracker.organization ?? ''}|${tracker.category ?? ''}`,
        200,
    );
    const trackerDomains = new Set(trackers.map((tracker) => tracker.domain).filter(Boolean));
    const trackingScore = trackers.length > 0
        ? calculateTrackingScore(trackerDomains.size)
        : Math.min(existing.breakdown?.tracking ?? 100, incoming.breakdown?.tracking ?? 100);

    // ── Cookies ───────────────────────────────────────────────────────────
    const cookies = uniqueAppend<CookieDetail>(
        existingEnriched?.cookies?.items ?? [],
        incomingEnriched?.cookies?.items ?? [],
        (cookie) => `${cookie.name}|${cookie.domain}`,
        100,
    );
    const cookieSummaryTotal = Math.max(
        cookies.length,
        existingEnriched?.cookies?.summary?.total ?? 0,
        incomingEnriched?.cookies?.summary?.total ?? 0,
    );
    const cookieScore = cookies.length > 0
        ? calculateEnrichedCookieScore(cookies)
        : Math.min(existing.breakdown?.cookies ?? 100, incoming.breakdown?.cookies ?? 100);

    // ── Fingerprinting ────────────────────────────────────────────────────
    const fingerprintingItems = uniqueAppend<FingerprintingDetail>(
        existingEnriched?.fingerprinting?.items ?? [],
        incomingEnriched?.fingerprinting?.items ?? [],
        (item) => `${item.technique}|${item.scriptDomain ?? ''}`,
        100,
    );
    const fpTechniques = [...new Set([
        ...fingerprintingItems.map((item) => item.technique).filter(Boolean),
        ...(existingEnriched?.fingerprinting?.summary?.techniques ?? []),
        ...(incomingEnriched?.fingerprinting?.summary?.techniques ?? []),
    ])];
    const fpAttempts = Math.max(
        fingerprintingItems.length,
        existingEnriched?.fingerprinting?.summary?.totalAttempts ?? 0,
        incomingEnriched?.fingerprinting?.summary?.totalAttempts ?? 0,
    );
    const fpScore = fpTechniques.length > 0
        ? calculateFingerprintingScore(fpTechniques)
        : Math.min(existing.breakdown?.fingerprinting ?? 100, incoming.breakdown?.fingerprinting ?? 100);

    // ── Form fields ───────────────────────────────────────────────────────
    const existingInput = existing.detectionDetails?.input;
    const incomingInput = incoming.detectionDetails?.input;
    const inputTypes = [...new Set([
        ...(existingInput?.types ?? []),
        ...(incomingInput?.types ?? []),
    ])];
    const inputTotal = Math.max(
        inputTypes.length,
        existingInput?.total ?? 0,
        incomingInput?.total ?? 0,
    );
    const inputSensitive = Math.max(existingInput?.sensitive ?? 0, incomingInput?.sensitive ?? 0);
    const inputScore = Math.min(existing.breakdown?.input ?? 100, incoming.breakdown?.input ?? 100);

    // ── Policy ────────────────────────────────────────────────────────────
    const policyChoice = choosePolicy(existing, incoming);
    const policyScore = policyChoice.score;
    const existingPolicy = existing.detectionDetails?.policy;
    const incomingPolicy = incoming.detectionDetails?.policy;

    // Public registration facts belong to the domain, not one page: keep the
    // newer answer across merges, including a visit buffered while locked.
    const domainRegistration = pickDomainRegistration(existing.domainRegistration, incoming.domainRegistration);

    const breakdown = {
        ...incoming.breakdown,
        tracking: trackingScore,
        cookies: cookieScore,
        fingerprinting: fpScore,
        input: inputScore,
        policy: policyScore,
    };
    const context: WssContext = {
        secure: incoming.secure ?? existing.secure,
        domainAgeScore: calculateDomainAgeScore(domainRegistration?.createdAt, now),
    };
    const grades = calculateSiteGrades(breakdown, context);

    const mergedEnriched: EnrichedDetectionDetails | undefined = existingEnriched || incomingEnriched
        ? {
            cookies: {
                items: cookies,
                summary: {
                    total: cookieSummaryTotal,
                    active: Math.max(
                        cookies.filter((cookie) => cookie.status === 'active').length,
                        existingEnriched?.cookies?.summary?.active ?? 0,
                        incomingEnriched?.cookies?.summary?.active ?? 0,
                    ),
                    blockedByBrowser: Math.max(
                        cookies.filter((cookie) => isStoppedBeforeLoading(cookie.status)).length,
                        existingEnriched?.cookies?.summary?.blockedByBrowser ?? 0,
                        incomingEnriched?.cookies?.summary?.blockedByBrowser ?? 0,
                    ),
                    byCategory: sumCategories(cookies),
                },
            },
            trackers: {
                items: trackers,
                summary: {
                    total: Math.max(
                        trackers.length,
                        existingEnriched?.trackers?.summary?.total ?? 0,
                        incomingEnriched?.trackers?.summary?.total ?? 0,
                    ),
                    active: Math.max(
                        trackers.filter((tracker) => tracker.status === 'active').length,
                        existingEnriched?.trackers?.summary?.active ?? 0,
                        incomingEnriched?.trackers?.summary?.active ?? 0,
                    ),
                    blockedByBrowser: Math.max(
                        trackers.filter((tracker) => isStoppedBeforeLoading(tracker.status)).length,
                        existingEnriched?.trackers?.summary?.blockedByBrowser ?? 0,
                        incomingEnriched?.trackers?.summary?.blockedByBrowser ?? 0,
                    ),
                    byCategory: sumCategories(trackers),
                },
            },
            networkRequests: incomingEnriched?.networkRequests
                ?? existingEnriched?.networkRequests
                ?? { items: [], summary: { total: 0, thirdParty: 0, blockedByBrowser: 0, trackerRequests: 0 } },
            headers: incomingEnriched?.headers
                ?? existingEnriched?.headers
                ?? { items: [], summary: { score: 0, present: 0, missing: 0, grade: 'F' } },
            fingerprinting: {
                items: fingerprintingItems,
                summary: {
                    totalAttempts: fpAttempts,
                    techniques: fpTechniques,
                    riskLevel: fpAttempts === 0
                        ? 'none'
                        : (existingEnriched?.fingerprinting?.summary?.riskLevel === 'high'
                            || incomingEnriched?.fingerprinting?.summary?.riskLevel === 'high')
                            ? 'high'
                            : 'medium',
                },
            },
            capturedAt: Math.max(
                existingEnriched?.capturedAt ?? 0,
                incomingEnriched?.capturedAt ?? 0,
                Date.now(),
            ),
        }
        : undefined;

    return {
        ...incoming,
        wss: calculateWSS(breakdown, context),
        safetyGrade: grades.safety,
        dataGrade: grades.data,
        breakdown,
        secure: context.secure,
        ...(domainRegistration ? { domainRegistration } : {}),
        detectionDetails: {
            ...existing.detectionDetails,
            ...incoming.detectionDetails,
            tracking: incoming.detectionDetails?.tracking ?? existing.detectionDetails?.tracking,
            cookies: incoming.detectionDetails?.cookies ?? existing.detectionDetails?.cookies,
            input: {
                ...(incomingInput ?? {}),
                types: inputTypes,
                total: inputTotal,
                sensitive: inputSensitive,
            },
            policy: policyChoice.policy,
            reputation: incoming.detectionDetails?.reputation ?? existing.detectionDetails?.reputation,
        },
        enrichedDetails: mergedEnriched,
    };
}
