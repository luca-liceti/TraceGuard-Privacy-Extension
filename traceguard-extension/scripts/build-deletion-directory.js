/**
 * =============================================================================
 * BUILD ACCOUNT DELETION DIRECTORY
 * =============================================================================
 *
 * Builds src/assets/deletion-directory.json from the JustDeleteMe dataset
 * (jdm-contrib/jdm, MIT license): one entry per service with the domains it
 * covers, the deletion or help page URL, its difficulty, the English steps,
 * and the deletion email address when the directory lists one.
 *
 * Only the fields TraceGuard shows are bundled. Localized notes, per-language
 * URLs, and per-service email templates are dropped to keep the asset small.
 * Domains are normalized and validated, and an edit that gives the same
 * domain to two services keeps it on the first one in source order so the
 * runtime lookup is unambiguous.
 *
 * Run: node scripts/build-deletion-directory.js
 * =============================================================================
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

const OUTPUT_FILE = path.join(__dirname, '../src/assets/deletion-directory.json');
const SOURCE_URL = 'https://raw.githubusercontent.com/jdm-contrib/jdm/master/_data/sites.json';
const SOURCE_NAME = 'jdm-contrib/jdm';
const DIFFICULTIES = new Set(['easy', 'medium', 'hard', 'limited', 'impossible']);
// Same rule as SAFE_EMAIL in src/lib/removal-request.ts: no mailto query or
// header characters in the address.
const SAFE_EMAIL = /^[A-Za-z0-9._'+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const HOST_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

function fetchText(url, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { headers: { 'User-Agent': 'TraceGuard-build/1.0' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                return resolve(fetchText(res.headers.location, timeoutMs));
            }
            let data = '';
            res.on('data', (chunk) => (data += chunk));
            res.on('end', () => {
                if (res.statusCode !== 200) {
                    return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
                }
                resolve(data);
            });
        });
        req.on('error', reject);
        req.setTimeout(timeoutMs, () => {
            req.destroy(new Error(`Timeout after ${timeoutMs}ms for ${url}`));
        });
    });
}

/** True for a public http(s) URL; loopback and private hosts are rejected. */
function isSafePublicHttpUrl(raw) {
    if (typeof raw !== 'string') return false;
    try {
        const parsed = new URL(raw.trim());
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
        const host = parsed.hostname.toLowerCase();
        if (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
            return false;
        }
        if (host.includes(':')) return false;
        const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
        if (ipv4) {
            const a = Number(ipv4[1]);
            const b = Number(ipv4[2]);
            return !(a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)
                || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168));
        }
        return true;
    } catch {
        return false;
    }
}

/** Lowercase host without www, port, path, or trailing dot; empty when invalid. */
function normalizeDomain(raw) {
    if (typeof raw !== 'string') return '';
    let value = raw.trim().toLowerCase();
    try {
        if (value.includes('://')) value = new URL(value).hostname;
    } catch {
        return '';
    }
    value = value.split('/')[0].split('?')[0].split('#')[0];
    value = value.replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '');
    if (!value || value.length > 253) return '';
    const labels = value.split('.');
    if (labels.length < 2) return '';
    if (labels.some((label) => !HOST_LABEL.test(label))) return '';
    return value;
}

/** Turn markdown links in the steps into plain text with the URL in brackets. */
function cleanNotes(raw) {
    if (typeof raw !== 'string') return '';
    return raw
        .replace(/\r\n?/g, '\n')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
        .replace(/[ \t]+/g, ' ')
        .trim();
}

function cleanEntry(raw, claimedDomains) {
    if (!raw || typeof raw !== 'object') return null;
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) return null;
    if (!DIFFICULTIES.has(raw.difficulty)) return null;
    if (!isSafePublicHttpUrl(raw.url)) return null;

    const domains = [];
    for (const candidate of Array.isArray(raw.domains) ? raw.domains : []) {
        const domain = normalizeDomain(candidate);
        if (domain && !claimedDomains.has(domain)) {
            claimedDomains.add(domain);
            domains.push(domain);
        }
    }
    if (domains.length === 0) return null;

    const entry = {
        name,
        domains,
        url: new URL(raw.url.trim()).href,
        difficulty: raw.difficulty,
    };
    const notes = cleanNotes(raw.notes);
    if (notes) entry.notes = notes;
    const email = typeof raw.email === 'string' ? raw.email.trim() : '';
    if (SAFE_EMAIL.test(email)) entry.email = email;
    return entry;
}

async function build() {
    try {
        const text = await fetchText(SOURCE_URL);
        const raw = JSON.parse(text);
        if (!Array.isArray(raw)) throw new Error('source is not an array');

        const claimedDomains = new Set();
        const entries = [];
        for (const item of raw) {
            const entry = cleanEntry(item, claimedDomains);
            if (entry) entries.push(entry);
        }
        if (entries.length === 0) throw new Error('no usable entries in source');

        const out = {
            source: SOURCE_NAME,
            sourceUrl: SOURCE_URL,
            license: 'MIT',
            capturedAt: new Date().toISOString(),
            entries,
        };
        fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(out)}\n`);
        console.log(`[deletions] Wrote ${entries.length} services (${claimedDomains.size} domains) to ${OUTPUT_FILE}`);
    } catch (error) {
        // Keep the last known-good snapshot so a release does not fail for
        // want of a network. Only abort when there is no snapshot yet.
        if (fs.existsSync(OUTPUT_FILE)) {
            console.warn('[deletions] Refresh failed; keeping existing snapshot.');
            console.warn('[deletions] Reason:', error.message);
            return;
        }
        console.error('[deletions] Refresh failed and no snapshot exists:', error.message);
        process.exit(1);
    }
}

build().catch((error) => {
    console.error(error);
    process.exit(1);
});
