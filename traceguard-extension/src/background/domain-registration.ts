/**
 * Applies domain registration facts to the visited site and recalculates the
 * safety grade.
 *
 * The network work runs outside the telemetry queue so a slow registry never
 * delays page analysis. The read, grade change, and write run inside it, so a
 * page analysis that lands at the same time cannot be overwritten.
 */
import { captureError, logEvent } from '../lib/diagnostics';
import { applyDomainRegistrationToSite } from '../lib/domain-registration';
import { calculateDomainAgeScore, domainAgeBand } from '../lib/scoring';
import { readSiteEntry, writeSiteCacheEntry } from '../lib/site-cache';
import { slimSiteData } from '../lib/site-sync';
import { readBuffer, storage, writeBuffer } from '../lib/storage';
import type { SiteRiskData } from '../lib/types';
import { resolveDomainRegistration } from './rdap';

export interface DomainRegistrationDeps {
    getCryptoKey: () => Promise<CryptoKey | null>;
    /** Serializes site-cache read-modify-write with page analysis writes. */
    queueWrite: (task: () => Promise<void>) => Promise<void>;
    /** Called after a grade changed so handovers already held can be repriced. */
    afterGradeChange: (key: CryptoKey | null) => Promise<void>;
}

/**
 * Looks up or reads cached registration facts for the hostname and, when a
 * site record exists, stores them on it and recalculates the grades. Safe to
 * call on every navigation: a fresh cache answer makes no request, and an
 * unchanged answer does not rewrite the site.
 */
export async function refreshDomainRegistration(
    hostname: string,
    deps: DomainRegistrationDeps,
): Promise<void> {
    const settings = await storage.getSettings();
    const now = Date.now();
    const resolution = await resolveDomainRegistration(hostname, {
        allowNetwork: settings.domainAgeLookup === true,
        now,
    });
    const { entry, registrable } = resolution;
    if (!entry || !registrable) return;

    await deps.queueWrite(async () => {
        const key = await deps.getCryptoKey();
        const site = key
            ? await readSiteEntry(hostname, key)
            : (await readBuffer<Record<string, SiteRiskData>>('bufferedSiteCache'))?.[hostname];
        if (!site?.breakdown) return;

        const previous = site.domainRegistration;
        if (previous
            && previous.status === entry.status
            && previous.createdAt === entry.createdAt
            && previous.registrar === entry.registrar
            && previous.checkedAt === entry.checkedAt) {
            return;
        }

        const updated = applyDomainRegistrationToSite(site, entry, now);
        if (key) {
            const written = await writeSiteCacheEntry(updated, key);
            if (!written) {
                // Never report a saved grade change when the shard write failed.
                captureError(
                    'storage',
                    new Error('siteCache shard could not be written'),
                    'rdap_site_write_failed',
                    { host: hostname },
                );
                return;
            }
        } else {
            const buffered = (await readBuffer<Record<string, SiteRiskData>>('bufferedSiteCache')) || {};
            buffered[hostname] = updated;
            await writeBuffer('bufferedSiteCache', buffered);
        }

        const state = await storage.getState();
        const current = state.currentSite;
        if (current?.domain === hostname
            && (current.safetyGrade !== updated.safetyGrade
                || current.domainRegistration?.checkedAt !== updated.domainRegistration?.checkedAt)) {
            await storage.updateState({ currentSite: slimSiteData(updated) });
        }

        const ageScore = calculateDomainAgeScore(entry.createdAt, now);
        logEvent('scoring', 'debug', 'domain_age_scored', 'Domain age factor applied to the safety grade', {
            host: hostname,
            tld: registrable.tld,
            band: domainAgeBand(ageScore),
            ageScore,
            included: ageScore !== null,
            status: entry.status,
            previousSafety: site.safetyGrade ?? null,
            safety: updated.safetyGrade ?? null,
            fallback: ageScore === null ? 'unknown-age' : null,
        });

        await deps.afterGradeChange(key);
    });
}
