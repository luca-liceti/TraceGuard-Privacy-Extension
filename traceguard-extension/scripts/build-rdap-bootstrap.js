/**
 * =============================================================================
 * BUILD RDAP BOOTSTRAP MAP AND PUBLIC SUFFIX RULES
 * =============================================================================
 *
 * Builds src/assets/rdap-bootstrap.json from two public sources:
 *  - the IANA RDAP DNS bootstrap (https://data.iana.org/rdap/dns.json): one
 *    HTTPS base URL per TLD, so a lookup needs no separate map request.
 *  - the public suffix list (https://publicsuffix.org/list/public_suffix_list.dat):
 *    ICANN-section multi-label, wildcard, and exception rules, so the extension
 *    can find a site's registrable domain instead of sending the wrong domain
 *    for endings like com.pl or wildcard registries like *.ck.
 *
 * Only HTTPS base URLs are kept. TLDs whose registry lists an HTTP-only
 * endpoint (for example .kg and .mg) are left out, so the extension shows
 * "Not available" for them without sending a request over plain HTTP.
 *
 * Private hosting suffixes (for example github.io) are not part of the ICANN
 * section, so user.github.io reduces to github.io: that returns the hosting
 * domain's facts and never sends the user's own subdomain to the registry.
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
const PUBLIC_SUFFIX_URL = 'https://publicsuffix.org/list/public_suffix_list.dat';
const PUBLIC_SUFFIX_NAME = 'Public Suffix List (ICANN section)';
const TLD_PATTERN = /^[a-z0-9-]{2,63}$/;
const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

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

/**
 * Extracts the ICANN-section rules the extension needs: every exact rule with
 * two or more labels, every wildcard rule (including single-label ones like
 * *.ck), and every exception rule. Exact single-label rules are omitted
 * because an unknown TLD already defaults to the implicit * rule. Unicode
 * rules are converted to punycode so they match browser hostnames.
 */
function parsePublicSuffixes(text) {
    const rules = new Set();
    let inIcann = false;
    let skipped = 0;
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (line === '// ===BEGIN ICANN DOMAINS===') {
            inIcann = true;
            continue;
        }
        if (line === '// ===END ICANN DOMAINS===') {
            inIcann = false;
            continue;
        }
        if (!inIcann || !line || line.startsWith('//')) continue;

        let prefix = '';
        let body = line;
        if (body.startsWith('!')) {
            prefix = '!';
            body = body.slice(1);
        } else if (body.startsWith('*.')) {
            prefix = '*.';
            body = body.slice(2);
        }
        if (!body) {
            skipped += 1;
            continue;
        }
        let ascii;
        try {
            ascii = new URL(`http://${body}`).hostname;
        } catch (error) {
            skipped += 1;
            continue;
        }
        if (!ascii || ascii.length > 253 || !ascii.split('.').every((label) => LABEL_PATTERN.test(label))) {
            skipped += 1;
            continue;
        }
        if (prefix !== '*.' && !ascii.includes('.')) continue;
        if (prefix === '!' && !ascii.includes('.')) continue;
        rules.add(`${prefix}${ascii}`);
    }
    return { rules: [...rules].sort(), skipped };
}

async function build() {
    try {
        const [ianaText, suffixText] = await Promise.all([
            fetchText(SOURCE_URL),
            fetchText(PUBLIC_SUFFIX_URL),
        ]);

        const raw = JSON.parse(ianaText);
        if (!Array.isArray(raw?.services)) throw new Error('IANA source has no services array');

        const map = new Map();
        let totalTlds = 0;
        const httpOnly = [];
        let skippedTlds = 0;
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
                    skippedTlds += 1;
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

        const { rules: publicSuffixes, skipped: skippedSuffixes } = parsePublicSuffixes(suffixText);
        if (!publicSuffixes.some((rule) => !rule.startsWith('!'))) {
            throw new Error('public suffix list has no usable rules');
        }

        const tlds = Object.fromEntries([...map.entries()].sort(([a], [b]) => a.localeCompare(b)));
        const out = {
            source: SOURCE_NAME,
            sourceUrl: SOURCE_URL,
            publicSuffixSource: PUBLIC_SUFFIX_NAME,
            publicSuffixUrl: PUBLIC_SUFFIX_URL,
            capturedAt: new Date().toISOString(),
            tlds,
            publicSuffixes,
        };
        fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(out)}\n`);
        console.log(
            `[rdap] Wrote ${map.size} HTTPS TLDs of ${totalTlds} (${httpOnly.length} HTTP-only skipped`
            + `${httpOnly.length ? `: ${httpOnly.sort().join(', ')}` : ''}, ${skippedTlds} invalid skipped) `
            + `and ${publicSuffixes.length} public suffix rules (${skippedSuffixes} invalid skipped) to ${OUTPUT_FILE}`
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
