/**
 * =============================================================================
 * BUILD RDAP BOOTSTRAP MAP
 * =============================================================================
 *
 * Builds src/assets/rdap-bootstrap.json from the IANA RDAP DNS bootstrap
 * (https://data.iana.org/rdap/dns.json): one HTTPS base URL per TLD. The
 * extension ships this map so a lookup needs no separate map request.
 *
 * Only HTTPS base URLs are kept. TLDs whose registry lists an HTTP-only
 * endpoint (for example .kg and .mg) are left out, so the extension shows
 * "Not available" for them without sending a request over plain HTTP.
 *
 * Run: node scripts/build-rdap-bootstrap.js
 * =============================================================================
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

const OUTPUT_FILE = path.join(__dirname, '../src/assets/rdap-bootstrap.json');
const SOURCE_URL = 'https://data.iana.org/rdap/dns.json';
const SOURCE_NAME = 'IANA RDAP DNS bootstrap';
const TLD_PATTERN = /^[a-z0-9-]{2,63}$/;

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

/** Keeps only an https:// URL with a trailing slash; returns null when unusable. */
function normalizeHttpsBase(raw) {
    if (typeof raw !== 'string') return null;
    const value = raw.trim();
    if (!value.startsWith('https://') || !URL.canParse(value)) return null;
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return null;
    return value.endsWith('/') ? value : `${value}/`;
}

async function build() {
    try {
        const text = await fetchText(SOURCE_URL);
        const raw = JSON.parse(text);
        if (!Array.isArray(raw?.services)) throw new Error('source has no services array');

        const map = new Map();
        let totalTlds = 0;
        const httpOnly = [];
        let skipped = 0;
        for (const service of raw.services) {
            if (!Array.isArray(service)) continue;
            const [tlds, urls] = service;
            if (!Array.isArray(tlds) || !Array.isArray(urls)) continue;
            const httpsBase = urls
                .map(normalizeHttpsBase)
                .find((base) => base !== null) ?? null;
            for (const rawTld of tlds) {
                if (typeof rawTld !== 'string') continue;
                const tld = rawTld.trim().toLowerCase();
                if (!TLD_PATTERN.test(tld)) {
                    skipped += 1;
                    continue;
                }
                totalTlds += 1;
                if (!httpsBase) {
                    httpOnly.push(tld);
                    continue;
                }
                // First service in source order keeps a TLD listed twice.
                if (!map.has(tld)) map.set(tld, httpsBase);
            }
        }
        if (map.size === 0) throw new Error('no usable HTTPS RDAP services in source');

        const tlds = Object.fromEntries([...map.entries()].sort(([a], [b]) => a.localeCompare(b)));
        const out = {
            source: SOURCE_NAME,
            sourceUrl: SOURCE_URL,
            capturedAt: new Date().toISOString(),
            tlds,
        };
        fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(out)}\n`);
        console.log(
            `[rdap] Wrote ${map.size} HTTPS TLDs of ${totalTlds} (${httpOnly.length} HTTP-only skipped`
            + `${httpOnly.length ? `: ${httpOnly.sort().join(', ')}` : ''}, ${skipped} invalid skipped) to ${OUTPUT_FILE}`
        );
    } catch (error) {
        // Keep the last known-good snapshot so a release does not fail for
        // want of a network. Only abort when there is no snapshot yet.
        if (fs.existsSync(OUTPUT_FILE)) {
            console.warn('[rdap] Refresh failed; keeping existing snapshot.');
            console.warn('[rdap] Reason:', error.message);
            return;
        }
        console.error('[rdap] Refresh failed and no snapshot exists:', error.message);
        process.exit(1);
    }
}

build().catch((error) => {
    console.error(error);
    process.exit(1);
});
