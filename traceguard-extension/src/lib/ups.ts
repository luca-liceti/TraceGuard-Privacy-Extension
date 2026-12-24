/**
 * The User Privacy Score, derived from open handovers at weak sites.
 *
 * UPS is not a running total. It is a function of the record: read the
 * handovers, price each one by field sensitivity and the site's current
 * grades, and turn the open cost into a score with a shrinking scale:
 *
 *     score = 100 * UPS_MIDPOINT / (UPS_MIDPOINT + openCost)
 *
 * The scale never reaches 0. Every new weak-site handover adds cost and lowers
 * the score; every closure mark removes that site's cost and raises it. Time
 * changes nothing: data does not become safer because it is old.
 *
 * A handover costs nothing when the site is good on both grades. The trusted
 * list (the allow list) can mark a site trusted for safety, so it can remove a
 * safety cost, but it never excuses a weak data grade. An unknown grade counts
 * as weak. Current grades are used at derivation time, so a site that changes
 * reprices its handovers instead of keeping an old price.
 *
 * Record 0012 classifies this as context: true information with no claim on
 * behaviour. Closing an account is the action the checklist asks for.
 */

import { getBasePenalty } from './pii';
import { SITE_GRADE_GOOD } from './scoring';
import type { CrossSiteExposure, SiteClosureMap } from './types';

/** Sensitivity bands, used to describe live exposures in plain language. */
export type SensitivityBand = 'critical' | 'high' | 'medium' | 'low';

/**
 * The tuning value in the shrinking scale. With an open cost of 50 the score is
 * 50; as cost grows the score keeps falling without ever reaching zero.
 */
export const UPS_MIDPOINT = 50;

/** One handover: a field type the user typed into a particular site. */
export interface Handover {
    fieldType: string;
    domain: string;
    /** Current data grade of the site, or null when unknown. */
    dataGrade: number | null;
    /** Current safety grade of the site, or null when unknown. */
    safetyGrade: number | null;
    /** True when the user's allow list vouches for the site's safety. */
    trustedForSafety?: boolean;
    /** When the user last handed this field type to this site, in epoch ms, or null. */
    lastSeen: number | null;
}

/** The stored event shape the score needs, without depending on its full type. */
export interface HandoverEvent {
    fieldType: string;
    site: string;
    timestamp?: number;
    siteWSS?: number;
    exempt?: boolean;
    /** True while the entry waits on the confirmation card's verdict. */
    penaltyPending?: boolean;
}

/** Current grades for one site, used to reprice every handover it holds. */
export interface SiteGradeSnapshot {
    safety: number | null;
    data: number | null;
    trustedForSafety?: boolean;
}

export type SiteGradeSource = Record<string, SiteGradeSnapshot | undefined>;

export interface HandoverContribution {
    fieldType: string;
    domain: string;
    /** What the handover costs right now. */
    baseWeight: number;
    weight: number;
    sensitivity: SensitivityBand;
    dataGrade: number | null;
    safetyGrade: number | null;
    /** Which grade made the handover cost something. */
    reason: 'data' | 'safety' | 'both';
}

export interface UpsBreakdown {
    /** The score, 0 to 100, rounded to one decimal. */
    score: number;
    /** The sum of every open cost. Zero means nothing is priced. */
    total: number;
    /** How many sites have at least one priced handover. */
    openSites: number;
    /** How many priced handovers are open. */
    openHandovers: number;
    /** The handovers that cost something, most expensive first. */
    contributions: HandoverContribution[];
}

/**
 * The sensitivity band for a field type, from the same penalty table the score
 * uses, so the count a user sees and the cost they pay cannot drift apart.
 */
export function sensitivityBand(fieldType: string): SensitivityBand {
    const base = getBasePenalty(fieldType);
    if (base >= 8) return 'critical';
    if (base >= 5) return 'high';
    if (base >= 3) return 'medium';
    return 'low';
}

function clampGrade(grade: number | null | undefined): number {
    if (typeof grade !== 'number' || !Number.isFinite(grade)) return 50;
    return Math.max(0, Math.min(100, grade));
}

/**
 * The cost of one handover before the shrinking scale.
 *
 * A site good on both grades costs 0. Otherwise the weaker grade sets the risk
 * multiplier from 1.4 (just under the good line) to 2.0 (grade 0). Unknown
 * grades count as 50, so an unknown site costs 1.5 times the field value.
 * The allow list can set the safety side to 100, never the data side.
 */
export function handoverBaseWeight(
    fieldType: string,
    dataGrade: number | null | undefined,
    safetyGrade: number | null | undefined,
    trustedForSafety: boolean = false,
): number {
    const base = getBasePenalty(fieldType);
    if (base <= 0) return 0;

    const data = clampGrade(dataGrade);
    const safety = trustedForSafety ? 100 : clampGrade(safetyGrade);
    if (data >= SITE_GRADE_GOOD && safety >= SITE_GRADE_GOOD) return 0;

    const weakest = Math.min(data, safety);
    return base * (1 + (100 - weakest) / 100);
}

/** The reason a handover costs something, for the audit trail. */
export function handoverReason(
    dataGrade: number | null | undefined,
    safetyGrade: number | null | undefined,
    trustedForSafety: boolean = false,
): 'data' | 'safety' | 'both' {
    const dataWeak = clampGrade(dataGrade) < SITE_GRADE_GOOD;
    const safetyWeak = !trustedForSafety && clampGrade(safetyGrade) < SITE_GRADE_GOOD;
    if (dataWeak && safetyWeak) return 'both';
    return safetyWeak ? 'safety' : 'data';
}

/**
 * The score from a list of handovers. The most recent entry for the same field
 * and site wins, so handing the same field over again refreshes one cost
 * instead of stacking a second one.
 */
export function scoreUps(handovers: Handover[]): UpsBreakdown {
    const latest = new Map<string, Handover>();
    for (const handover of handovers) {
        const key = `${handover.fieldType}\u0000${handover.domain}`;
        const existing = latest.get(key);
        const a = handover.lastSeen ?? -Infinity;
        const b = existing?.lastSeen ?? -Infinity;
        if (!existing || a > b) latest.set(key, handover);
    }

    const contributions: HandoverContribution[] = [];
    const openDomains = new Set<string>();
    let total = 0;

    for (const handover of latest.values()) {
        const cost = handoverBaseWeight(handover.fieldType, handover.dataGrade, handover.safetyGrade, handover.trustedForSafety);
        if (cost <= 0) continue;

        total += cost;
        openDomains.add(handover.domain);
        contributions.push({
            fieldType: handover.fieldType,
            domain: handover.domain,
            baseWeight: Math.round(cost * 100) / 100,
            weight: Math.round(cost * 100) / 100,
            sensitivity: sensitivityBand(handover.fieldType),
            dataGrade: handover.dataGrade,
            safetyGrade: handover.safetyGrade,
            reason: handoverReason(handover.dataGrade, handover.safetyGrade, handover.trustedForSafety),
        });
    }

    contributions.sort((a, b) => b.weight - a.weight);

    return {
        score: Math.round((100 * UPS_MIDPOINT) / (UPS_MIDPOINT + total) * 10) / 10,
        total: Math.round(total * 100) / 100,
        openSites: openDomains.size,
        openHandovers: contributions.length,
        contributions,
    };
}

/** Live exposures counted by band, so the record can be described in counts as well as in a number. */
export function countByBand(breakdown: UpsBreakdown): Record<SensitivityBand, number> {
    const counts: Record<SensitivityBand, number> = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const contribution of breakdown.contributions) counts[contribution.sensitivity] += 1;
    return counts;
}

/**
 * Turns stored state into the handovers the score prices.
 *
 * Closed sites are skipped: a closure mark clears every handover at that site,
 * and the next handover there after the mark starts a new open cost. Grades
 * come from the site's current record, not from the moment of entry.
 */
export function buildHandovers(
    exposure: CrossSiteExposure | null | undefined,
    events: readonly HandoverEvent[] | null | undefined,
    siteGrades: SiteGradeSource = {},
    closures: SiteClosureMap = {},
): Handover[] {
    const latestEvent = new Map<string, HandoverEvent>();
    for (const event of events ?? []) {
        if (!event || typeof event.site !== 'string' || typeof event.fieldType !== 'string') continue;
        const key = `${event.fieldType}\u0000${event.site}`;
        const existing = latestEvent.get(key);
        const at = typeof event.timestamp === 'number' ? event.timestamp : -Infinity;
        const existingAt = existing && typeof existing.timestamp === 'number' ? existing.timestamp : -Infinity;
        if (!existing || at > existingAt) latestEvent.set(key, event);
    }

    const handovers: Handover[] = [];
    for (const [fieldType, domains] of Object.entries(exposure ?? {})) {
        if (!Array.isArray(domains)) continue;
        for (const domain of domains) {
            if (typeof domain !== 'string' || domain.length === 0) continue;
            const event = latestEvent.get(`${fieldType}\u0000${domain}`);
            if (event?.penaltyPending === true) continue;
            // The closure mark clears open handovers at this site. A handover
            // recorded after the mark is a new cost, so compare timestamps.
            const closedAt = closures[domain]?.closedAt;
            if (typeof closedAt === 'number') {
                const lastSeen = typeof event?.timestamp === 'number' ? event.timestamp : null;
                // Same boundary as isActiveDuplicate: a handover at the exact
                // closure millisecond still counts as active, so the journal
                // and the score agree on whether a new entry is needed.
                if (lastSeen === null || lastSeen < closedAt) continue;
            }
            const grades = siteGrades[domain];
            handovers.push({
                fieldType,
                domain,
                dataGrade: typeof grades?.data === 'number' ? grades.data : null,
                safetyGrade: typeof grades?.safety === 'number' ? grades.safety : null,
                trustedForSafety: grades?.trustedForSafety === true,
                lastSeen: typeof event?.timestamp === 'number' ? event.timestamp : null,
            });
        }
    }

    return handovers;
}
