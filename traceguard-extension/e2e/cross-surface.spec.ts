/**
 * =============================================================================
 * CROSS-SURFACE TEST (PLAN.md, T90)
 * =============================================================================
 *
 * Twenty real domains are served from this machine, one after another. Each
 * domain is visited, then the same site is read from the popup, the side panel,
 * and the dashboard. Every surface must show the domain, the score the worker
 * stored, and the same safety label. The panel and the dashboard must also
 * agree on the policy grade, and no surface may show the known empty-state or
 * error copy. A console error on any page fails the run.
 *
 * The domains are real names mapped to 127.0.0.1, so the content script sees a
 * normal public hostname and the bundled ToS;DR data can enrich it. Some of
 * them are HSTS-preloaded and Chromium upgrades them to https before the
 * request leaves the browser, so every domain is served over HTTPS with one
 * throwaway certificate and `--ignore-certificate-errors`.
 *
 * The popup and side panel are opened as background tabs: a foreground tab
 * would become the active tab and both surfaces correctly refuse to describe a
 * `chrome-extension://` page. The dashboard reads the stored site, so it can be
 * a normal tab.
 */
import { test, expect, chromium } from '@playwright/test';
import type { BrowserContext, Page, Worker } from '@playwright/test';
import { createServer } from 'node:https';
import type { Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const EXTENSION_PATH = path.resolve(__dirname, '../dist');
const DOMAINS = [
    'google.com',
    'youtube.com',
    'facebook.com',
    'instagram.com',
    'x.com',
    'reddit.com',
    'amazon.com',
    'apple.com',
    'microsoft.com',
    'netflix.com',
    'spotify.com',
    'linkedin.com',
    'tiktok.com',
    'discord.com',
    'wikipedia.org',
    'github.com',
    'stackoverflow.com',
    'dropbox.com',
    'slack.com',
    'zoom.us',
];

const EMPTY_OR_ERROR = [
    'Could not check this site',
    'Navigate to a website to see its safety score',
    'TraceGuard cannot analyze this page',
];

let context: BrowserContext;
let server: Server;
let port: number;
let userDataDir: string;
let certDir: string;
let extensionId: string;
let worker: Worker;

/** A page whose cookie and form-field counts differ per domain, so scores vary. */
function pageFor(domain: string, index: number): string {
    const fields = Array.from({ length: index % 4 }, (_, field) => {
        const type = field % 2 === 0 ? 'email' : 'password';
        return `<input type="${type}" name="${type}${field}" autocomplete="off">`;
    }).join('');
    return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>${domain}</title></head>
  <body><h1>${domain}</h1><form>${fields}<button>Continue</button></form></body>
</html>`;
}

test.beforeAll(async () => {
    // Every domain is HSTS-eligible, and some Chromium builds upgrade them to
    // https before the request leaves the browser. Serve HTTPS for all of them
    // and let the test browser ignore the throwaway certificate.
    certDir = await mkdtemp(path.join(tmpdir(), 'traceguard-cross-surface-cert-'));
    execFileSync('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', path.join(certDir, 'key.pem'),
        '-out', path.join(certDir, 'cert.pem'),
        '-days', '1', '-subj', '/CN=traceguard.test',
        '-addext', `subjectAltName=${DOMAINS.map((domain) => `DNS:${domain}`).join(',')}`,
    ]);
    const key = await readFile(path.join(certDir, 'key.pem'));
    const cert = await readFile(path.join(certDir, 'cert.pem'));
    server = createServer({ key, cert }, (request, response) => {
        const host = String(request.headers.host ?? '').split(':')[0];
        const index = Math.max(0, DOMAINS.indexOf(host));
        const headers: Record<string, string | string[]> = { 'Content-Type': 'text/html; charset=utf-8' };
        if (index % 2 === 0) {
            headers['Content-Security-Policy'] = "default-src 'self'";
            headers['X-Content-Type-Options'] = 'nosniff';
            headers['X-Frame-Options'] = 'DENY';
        }
        const cookies = Array.from({ length: index % 3 }, (_, cookie) => `track${index}_${cookie}=1; Path=/`);
        if (cookies.length > 0) headers['Set-Cookie'] = cookies;
        response.writeHead(200, headers);
        response.end(pageFor(host, index));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;

    userDataDir = await mkdtemp(path.join(tmpdir(), 'traceguard-cross-surface-'));
    const rules = DOMAINS.map((domain) => `MAP ${domain} 127.0.0.1`).join(',');
    context = await chromium.launchPersistentContext(userDataDir, {
        channel: 'chromium',
        headless: true,
        ignoreHTTPSErrors: true,
        args: [
            `--disable-extensions-except=${EXTENSION_PATH}`,
            `--load-extension=${EXTENSION_PATH}`,
            `--host-resolver-rules=${rules}`,
            '--ignore-certificate-errors',
            '--no-first-run',
        ],
    });

    worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    extensionId = new URL(worker.url()).host;
    await worker.evaluate(async () => {
        await chrome.storage.local.set({
            cryptoSalt: Array.from({ length: 16 }, (_, index) => index + 1),
            validator: 'traceguard-cross-surface-validator',
        });
        await chrome.storage.session.set({
            cryptoKeyHex: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
        });
    });
});

test.afterAll(async () => {
    await context?.close();
    if (userDataDir) await rm(userDataDir, { recursive: true, force: true });
    if (certDir) await rm(certDir, { recursive: true, force: true });
    await new Promise<void>((resolve) => server?.close(() => resolve()));
});

function watch(page: Page, surface: string, errors: string[]): void {
    page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`${surface}: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`${surface}: ${String(error)}`));
}

/** Open `url` in a background tab, with console capture before it loads. */
async function openBackground(url: string, surface: string, errors: string[], sitePage: Page): Promise<Page> {
    const page = await context.newPage();
    watch(page, surface, errors);
    await sitePage.bringToFront();
    await page.goto(url);
    return page;
}

async function currentSite(): Promise<{ domain: string; wss: number } | null> {
    return worker.evaluate(async () => {
        const { state } = await chrome.storage.local.get('state');
        const site = state?.currentSite;
        return site ? { domain: site.domain, wss: site.wss } : null;
    });
}

function normalizeGrade(grade: string): string {
    const trimmed = grade.trim();
    return trimmed === '' || trimmed === '—' || trimmed === '-' ? 'N/A' : trimmed;
}

test('20 domains show the same verdict in the popup, the side panel, and the dashboard', async () => {
    test.setTimeout(900_000);
    const sitePage = await context.newPage();
    const errors: string[] = [];
    watch(sitePage, 'site', errors);

    for (const domain of DOMAINS) {

        // The site page must be the active tab when the popup and panel ask the
        // worker which site they describe.
        await sitePage.bringToFront();
        await sitePage.goto(`https://${domain}:${port}/`);

        await expect.poll(async () => (await currentSite())?.domain ?? null, {
            timeout: 45_000,
        }).toBe(domain);
        // Enrichment can raise the score after the first write. Let it settle
        // before any surface reads the value.
        await sitePage.waitForTimeout(2_500);
        const stored = await currentSite();
        expect(stored).not.toBeNull();
        expect(stored!.wss).toBeGreaterThanOrEqual(0);
        expect(stored!.wss).toBeLessThanOrEqual(100);

        const popup = await openBackground(`chrome-extension://${extensionId}/src/popup/index.html`, 'popup', errors, sitePage);
        await expect(popup.getByText(domain, { exact: true })).toBeVisible();
        const popupText = await popup.locator('body').innerText();
        expect(popupText).not.toMatch(new RegExp(EMPTY_OR_ERROR.join('|')));
        const popupScore = Number((await popup.locator('span.text-4xl').innerText()).trim());
        const label = (await popup.locator('span.rounded-full').first().innerText()).trim();
        expect(popupScore).toBe(stored!.wss);
        expect(label.length).toBeGreaterThan(0);

        const panel = await openBackground(`chrome-extension://${extensionId}/src/sidepanel/index.html`, 'panel', errors, sitePage);
        await expect(panel.getByText(domain, { exact: true }).first()).toBeVisible();
        const panelText = await panel.locator('body').innerText();
        expect(panelText).not.toMatch(new RegExp(EMPTY_OR_ERROR.join('|')));
        // The panel's first large number is the device-wide privacy score; the
        // site score is the number right after the card's label.
        const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const panelMatch = panelText.match(new RegExp(`Website Safety\\s+${escapedLabel}\\s+(\\d+)`));
        expect(panelMatch, `side panel shows a score for ${domain}`).not.toBeNull();
        const panelScore = Number(panelMatch![1]);
        expect(panelScore).toBe(popupScore);
        await expect(panel.getByText(label, { exact: true }).first()).toBeVisible();
        const panelGrade = panelText.match(/Privacy Policy(?:\s*\(\d+%\))?\s+([A-F]|—|N\/A)(?:\s|$)/)?.[1];
        expect(panelGrade, `side panel shows a policy grade for ${domain}`).toBeTruthy();

        const dashboard = await context.newPage();
        watch(dashboard, 'dashboard', errors);
        await dashboard.goto(`chrome-extension://${extensionId}/src/dashboard/index.html#/overview?viewSite=${encodeURIComponent(domain)}`);
        const sheet = dashboard.getByRole('dialog');
        await expect(sheet).toBeVisible({ timeout: 30_000 });
        await expect(sheet.getByText(domain, { exact: true }).first()).toBeVisible();
        const dashboardScoreText = sheet.getByTestId('site-details-score');
        // Storage can still be settling when the sheet opens. Wait for the
        // canonical score, then check it matches the popup.
        await expect(dashboardScoreText).toHaveText(String(popupScore), { timeout: 15_000 });
        const dashboardScore = Number((await dashboardScoreText.innerText()).trim());
        expect(dashboardScore).toBe(popupScore);
        await expect(sheet.getByTestId('site-details-level')).toHaveText(label);
        const row = dashboard.locator('tbody tr', { hasText: domain }).first();
        await expect(row).toBeVisible();
        const rowLabel = (await row.locator('td').nth(2).innerText()).trim();
        expect(rowLabel).toBe(label);
        const dashboardText = await dashboard.locator('body').innerText();
        expect(dashboardText).not.toMatch(new RegExp(EMPTY_OR_ERROR.join('|')));
        const policyCell = (await row.locator('td').nth(7).innerText()).trim();
        expect(normalizeGrade(policyCell)).toBe(normalizeGrade(panelGrade!));
        const sheetGrade = (await sheet.getByText(/^Grade:/).first().locator('..').innerText())
            .replace('Grade:', '')
            .trim();
        expect(normalizeGrade(sheetGrade)).toBe(normalizeGrade(panelGrade!));

        await popup.close();
        await panel.close();
        await dashboard.close();
        expect(errors).toEqual([]);
    }
});
