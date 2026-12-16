/**
 * =============================================================================
 * EXPORT, Single canonical "Export Data" path
 * =============================================================================
 *
 * Both the Settings modal and the search-command palette route through
 * `exportAllData` so they behave identically. The exported backup:
 *   - never includes the raw buffer encryption key (`bufferKeyHex`)
 *   - decrypts vault fields only when the vault is unlocked (so the backup is
 *     actually usable)
 *   - strips cookie values and request query strings as a defensive measure
 *   - can be password-protected with PBKDF2-SHA256 + AES-GCM
 *
 * The password decision and prompt live in the UI (ExportDataDialog), not here,
 * so the export never relies on browser `confirm`/`prompt` dialogs.
 * =============================================================================
 */

import { z } from 'zod';

import {
    DECRYPT_FAILED,
    decryptData,
    decryptDataStrict,
    deriveKeyFromPassword,
    encryptData,
    generateSalt,
    importKey,
} from './crypto';
import { readSiteCache, replaceSiteCache, SITE_CACHE_PREFIX } from './site-cache';
import type { SiteRiskData } from './types';

const PBKDF2_ITERATIONS = 600000;

// Fields that are stored AES-GCM-encrypted when the vault is unlocked.
const VAULT_FIELDS: Array<[string, 'object' | 'array']> = [
    ['crossSiteExposure', 'object'],
    ['scoreHistory', 'array'],
    ['piiDetections', 'array'],
    ['detectorLogs', 'array'],
    ['notifications', 'array'],
    ['localPolicyReports', 'object'],
];

/**
 * Reliably saves a JSON payload to the user's machine and resolves only when
 * the browser has actually finished writing the file (or rejects when the
 * save was cancelled or interrupted). Uses the `downloads` API when available
 * so the caller never shows a false "exported" toast for a save that did not
 * happen.
 */
export async function downloadJson(json: string, filename: string): Promise<void> {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    if (typeof chrome.downloads?.download === 'function') {
        const id = await chrome.downloads.download({ url, filename, saveAs: false });

        // Chrome reports `in_progress` before `complete`, so only a terminal
        // state decides the outcome. The listener is attached before the file
        // can finish, and `search` closes the race where a small file completes
        // before the first change event reaches us.
        await new Promise<void>((resolve, reject) => {
            let settled = false;
            const finish = (error?: Error) => {
                if (settled) return;
                settled = true;
                chrome.downloads.onChanged.removeListener(listener);
                clearTimeout(timer);
                URL.revokeObjectURL(url);
                if (error) reject(error);
                else resolve();
            };
            const listener = (delta: chrome.downloads.DownloadDelta) => {
                if (delta.id !== id || !delta.state) return;
                if (delta.state.current === 'complete') {
                    finish();
                } else if (delta.state.current === 'interrupted') {
                    finish(new Error('The download was interrupted before it finished.'));
                }
            };
            // A download that never reports a terminal state must not leave the
            // dialog waiting forever.
            const timer = setTimeout(
                () => finish(new Error('The download did not finish in time.')),
                60_000
            );
            chrome.downloads.onChanged.addListener(listener);

            chrome.downloads.search({ id })
                .then(([item]) => {
                    if (item?.state === 'complete') finish();
                    else if (item?.state === 'interrupted') {
                        finish(new Error('The download was interrupted before it finished.'));
                    }
                })
                .catch(() => { /* search is best-effort; the listener still decides */ });
        });
        return;
    }

    // Fallback for contexts without the downloads permission: anchor click.
    // The blob URL must outlive the save, so revoke it late instead of
    // immediately — an immediate revoke can abort a download that is waiting
    // on the OS "save as" dialog.
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function triggerDownload(json: string, passwordProtected: boolean): Promise<void> {
    await downloadJson(
        json,
        `traceguard-backup${passwordProtected ? '-encrypted' : ''}-${new Date().toISOString().split('T')[0]}.json`
    );
}

/**
 * Gathers, sanitizes, optionally encrypts, and downloads a full data backup.
 * Pass a non-empty `password` to encrypt the backup, or `null` for a plaintext
 * export. `vaultKey` is the key already verified from the vault password; when
 * it is omitted, the unlocked session key is used. Throws on failure; the
 * caller handles cancellation and toasts.
 */
export async function exportAllData(password: string | null, vaultKey?: CryptoKey): Promise<void> {
    const allData: Record<string, unknown> = await chrome.storage.local.get(null);

    // Never export vault credential material. The backup envelope carries its
    // own salt, and importing these would break the current vault.
    delete allData.bufferKeyHex;
    delete allData.cryptoKeyHex;
    delete allData.cryptoSalt;
    delete allData.validator;

    // Shards are an internal storage shape. The backup keeps the stable
    // `siteCache` object and never includes the shard keys.
    for (const key of Object.keys(allData)) {
        if (key.startsWith(SITE_CACHE_PREFIX)) delete allData[key];
    }

    // Decrypt vault fields with the verified key, or fall back to the unlocked
    // session key for callers that do not provide one.
    let key = vaultKey ?? null;
    if (!key) {
        const session = await chrome.storage.session.get<{ cryptoKeyHex?: string }>('cryptoKeyHex');
        if (session.cryptoKeyHex) key = await importKey(session.cryptoKeyHex);
    }
    if (!key) {
        const hasVaultData = VAULT_FIELDS.some(([field]) => allData[field] !== undefined);
        if (hasVaultData) {
            throw new Error('Unlock your vault before exporting, or the backup will not contain your encrypted history.');
        }
    } else {
        for (const [field] of VAULT_FIELDS) {
            if (typeof allData[field] === 'string') {
                // A field that cannot be decrypted must abort the export. Writing
                // an empty object or array would tell the user their history was
                // backed up when the backup has lost it.
                const decrypted = await decryptDataStrict(key, allData[field] as string);
                if (decrypted === DECRYPT_FAILED) {
                    throw new Error(`The protected "${field}" data could not be decrypted, so nothing was exported.`);
                }
                allData[field] = decrypted;
            }
        }
        allData.siteCache = await readSiteCache(key);
    }

    // Defensively strip legacy cookie values / query strings.
    if (allData.siteCache && typeof allData.siteCache === 'object') {
        for (const site of Object.values(allData.siteCache as Record<string, any>)) {
            const enriched = site?.enrichedDetails;
            if (enriched?.cookies?.items) {
                for (const c of enriched.cookies.items) delete c.value;
            }
            if (enriched?.networkRequests?.items) {
                for (const r of enriched.networkRequests.items) {
                    if (typeof r.url === 'string') {
                        try {
                            const u = new URL(r.url);
                            r.url = u.origin + u.pathname;
                        } catch {
                            /* keep as-is */
                        }
                    }
                }
            }
        }
    }

    if (password) {
        const salt = generateSalt();
        const key = await deriveKeyFromPassword(password, salt);
        const payload = await encryptData(key, allData);
        const envelope = {
            format: 'traceguard-backup',
            version: 1,
            encrypted: true,
            kdf: {
                name: 'PBKDF2-SHA256',
                iterations: PBKDF2_ITERATIONS,
                salt: Array.from(salt),
            },
            payload,
        };
        await triggerDownload(JSON.stringify(envelope, null, 2), true);
    } else {
        await triggerDownload(JSON.stringify(allData, null, 2), false);
    }
}

// Fields that can be restored from a backup. Vault fields are re-encrypted
// with the current session key on import; plaintext fields are written as-is.
// Credential material (cryptoSalt, validator, bufferKeyHex, cryptoKeyHex) is
// deliberately excluded - importing it would break the current vault.
const IMPORTABLE_VAULT_KEYS = [
    'siteCache',
    'crossSiteExposure',
    'scoreHistory',
    'piiDetections',
    'detectorLogs',
    'notifications',
    'localPolicyReports',
] as const;

/** Largest backup the importer will read into memory, in characters. */
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

/**
 * A backup is user-supplied JSON, so each restorable plaintext key is validated
 * before it reaches storage. Without this a malformed file could write a
 * non-array allow list, an out-of-range threshold, or a settings object the rest
 * of the extension cannot read.
 */
const UserSettingsSchema = z.object({
    enabled: z.boolean().optional(),
    notifications: z.boolean().optional(),
    theme: z.enum(['light', 'dark', 'system']).optional(),
    whitelist: z.array(z.string().min(1).max(255)).max(5000).optional(),
    blacklist: z.array(z.string().min(1).max(255)).max(5000).optional(),
    notificationLevel: z.enum(['silent', 'balanced', 'aggressive']).optional(),
    wssThreshold: z.number().finite().min(0).max(100).optional(),
    logRetentionDays: z.number().finite().min(0).max(3650).optional(),
    enablePIIDetection: z.boolean().optional(),
    displayMode: z.enum(['popup', 'sidebar']).optional(),
    autoLockTimeout: z.number().finite().min(-1).max(10080).optional(),
    databaseRefreshDays: z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(7), z.literal(14), z.literal(30)]).optional(),
    enableCloudTosdr: z.boolean().optional(),
    enableLocalSummaries: z.boolean().optional(),
    localSummaryModel: z.string().max(100).optional(),
    enableLocalPolicyReports: z.boolean().optional(),
    weeklyDigest: z.boolean().optional(),
    reviewedDomains: z.array(z.string().min(1).max(255)).max(5000).optional(),
    devMode: z.boolean().optional(),
}).passthrough();

const AppStateSchema = z.object({
    ups: z.number().finite().min(0).max(100).optional(),
    sitesAnalyzed: z.number().finite().min(0).optional(),
    trackersDetected: z.number().finite().min(0).optional(),
    piiEventsCount: z.number().finite().min(0).optional(),
    currentSite: z.unknown().optional(),
}).passthrough();

/** Most sites a single backup may restore. */
const MAX_IMPORTED_SITES = 10_000;

const SiteEntrySchema = z.object({
    domain: z.string().min(1).max(253),
    wss: z.number().finite().min(0).max(100),
    breakdown: z.object({
        reputation: z.number().finite().min(0).max(100).optional(),
        tracking: z.number().finite().min(0).max(100).optional(),
        cookies: z.number().finite().min(0).max(100).optional(),
        fingerprinting: z.number().finite().min(0).max(100).optional(),
        input: z.number().finite().min(0).max(100).optional(),
        policy: z.number().finite().min(0).max(100).optional(),
    }).passthrough(),
    lastAnalyzed: z.union([z.number().finite(), z.string().max(50)]),
    visitCount: z.number().int().min(0).max(1_000_000).optional(),
    lastVisit: z.number().finite().optional(),
    detectionDetails: z.record(z.string(), z.unknown()).optional(),
    enrichedDetails: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

const SiteCacheSchema = z.record(z.string().min(1).max(253), SiteEntrySchema);

const TosdrCacheSchema = z.record(z.string().min(1).max(253), z.object({
    data: z.object({
        found: z.boolean(),
        score: z.number().finite().min(0).max(100),
        grade: z.string().max(4).optional(),
        source: z.string().max(50).optional(),
    }).passthrough(),
    timestamp: z.number().finite(),
}).passthrough());

/**
 * Validate every restored site entry and strip a copied report grade or source.
 * A site entry describes what this browser measured; an imported grade would
 * otherwise let a crafted backup turn the detector header into a report.
 */
function validateSiteCache(value: unknown): Record<string, SiteRiskData> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error('This backup\'s "siteCache" data is not valid.');
    }
    if (Object.keys(value).length > MAX_IMPORTED_SITES) {
        throw new Error('This backup contains too many sites to import.');
    }
    const result = SiteCacheSchema.safeParse(value);
    if (!result.success) throw new Error('This backup contains an invalid site entry.');
    const sites = result.data as unknown as Record<string, SiteRiskData>;
    for (const [domain, site] of Object.entries(sites)) {
        if (site.domain !== domain) throw new Error('This backup contains a site entry for the wrong domain.');
        const policy = (site.detectionDetails as Record<string, unknown> | undefined)?.policy;
        if (policy && typeof policy === 'object') {
            delete (policy as { grade?: unknown }).grade;
            delete (policy as { source?: unknown }).source;
        }
    }
    return sites;
}

/**
 * Restores a TraceGuard backup (plaintext or password-protected).
 *
 * Requires the vault to be unlocked so restored vault fields can be re-encrypted
 * with the current master-password key. Throws with a human-readable message on
 * malformed input, a wrong/missing password, or a locked vault.
 *
 * @returns The list of storage keys that were restored.
 */
export async function importAllData(
    text: string,
    password: string | null,
    options: { allowPlaintext?: boolean } = {},
): Promise<string[]> {
    if (text.length > MAX_BACKUP_BYTES) {
        throw new Error('This backup is too large to import (50 MB limit).');
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        throw new Error('This file is not valid JSON.');
    }

    const isEnvelope = parsed !== null
        && typeof parsed === 'object'
        && (parsed as { format?: string }).format === 'traceguard-backup';
    if (!isEnvelope
        && parsed !== null
        && typeof parsed === 'object'
        && !Array.isArray(parsed)
        && !options.allowPlaintext) {
        throw new Error('This backup is not password-protected. Confirm that you want to import unencrypted data.');
    }

    let data: Record<string, unknown>;
    if (isEnvelope) {
        const envelope = parsed as { encrypted?: boolean; kdf?: { salt: number[] }; payload?: string };
        if (envelope.encrypted) {
            if (!password) throw new Error('This backup is password-protected. Enter its password to import.');
            if (!Array.isArray(envelope.kdf?.salt) || typeof envelope.payload !== 'string') {
                throw new Error('This backup is malformed.');
            }
            const salt = new Uint8Array(envelope.kdf.salt);
            const key = await deriveKeyFromPassword(password, salt);
            const decrypted = await decryptData(key, envelope.payload);
            if (!decrypted || typeof decrypted !== 'object' || Array.isArray(decrypted)) {
                throw new Error('Incorrect password, or the backup is corrupt.');
            }
            data = decrypted as Record<string, unknown>;
        } else {
            throw new Error('This backup is malformed.');
        }
    } else if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
    } else {
        throw new Error('This file is not a TraceGuard backup.');
    }

    // Validate everything before writing anything, so a bad file cannot leave a
    // half-restored backup behind.
    const vault: Array<[string, unknown]> = [];
    for (const k of IMPORTABLE_VAULT_KEYS) {
        if (!(k in data)) continue;
        const value = data[k];
        // The policy report cache is an object with `reports` and `domains`;
        // the other object fields are domain maps.
        const isObject = k === 'siteCache' || k === 'crossSiteExposure' || k === 'localPolicyReports';
        const valid = isObject
            ? typeof value === 'object' && value !== null && !Array.isArray(value)
            : Array.isArray(value);
        if (!valid) throw new Error(`This backup's "${k}" data is not valid.`);
        vault.push([k, k === 'siteCache' ? validateSiteCache(value) : value]);
    }

    const plain: Array<[string, unknown]> = [];
    if ('settings' in data) {
        const result = UserSettingsSchema.safeParse(data.settings);
        if (!result.success) throw new Error('This backup contains invalid settings.');
        plain.push(['settings', result.data]);
    }
    if ('state' in data) {
        const result = AppStateSchema.safeParse(data.state);
        if (!result.success) throw new Error('This backup contains an invalid app state.');
        plain.push(['state', result.data]);
    }
    if ('tosdr_cache' in data) {
        const value = data.tosdr_cache;
        if (typeof value !== 'object' || value === null || Array.isArray(value)
            || Object.keys(value).length > MAX_IMPORTED_SITES) {
            throw new Error('This backup contains an invalid rating cache.');
        }
        const result = TosdrCacheSchema.safeParse(value);
        if (!result.success) throw new Error('This backup contains an invalid rating cache.');
        plain.push(['tosdr_cache', result.data]);
    }

    const session = await chrome.storage.session.get<{ cryptoKeyHex?: string }>('cryptoKeyHex');
    if (!session.cryptoKeyHex) throw new Error('Unlock your vault before importing a backup.');
    const key = await importKey(session.cryptoKeyHex);

    const restored: string[] = [];
    for (const [k, value] of vault) {
        if (k === 'siteCache') {
            // Replace, do not merge: an import is a restore, not a union with
            // whatever this installation had before.
            const written = await replaceSiteCache(value as Record<string, SiteRiskData>, key);
            if (!written) throw new Error('The backup site cache could not be written.');
        } else {
            await chrome.storage.local.set({ [k]: await encryptData(key, value) });
        }
        restored.push(k);
    }
    for (const [k, value] of plain) {
        await chrome.storage.local.set({ [k]: value });
        restored.push(k);
    }

    return restored;
}
