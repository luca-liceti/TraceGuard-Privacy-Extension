/**
 * =============================================================================
 * POPUP SMOKE TEST (PLAN.md, T91)
 * =============================================================================
 *
 * Loads the built extension into a real Chromium profile, visits a page, and
 * opens the popup 20 times. Every open must show the page's domain and the
 * score the worker stored for it.
 *
 * Two details make this a real test instead of a mock:
 *
 * - The page comes from a local server, but `127.0.0.1` is a local address the
 *   content script deliberately skips. `traceguard-e2e.com` is mapped to
 *   127.0.0.1 by a Chrome resolver rule, so the URL stays public-looking while
 *   no request leaves the machine.
 * - The popup page is opened as a background tab through `chrome.tabs.create`,
 *   because Playwright cannot click the toolbar icon. A foreground tab would
 *   become the active tab and the popup would correctly say it cannot analyze
 *   a `chrome-extension://` page.
 */
import { test, expect, chromium } from '@playwright/test';
import type { BrowserContext, Page, Worker } from '@playwright/test';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const EXTENSION_PATH = path.resolve(__dirname, '../dist');
const SITE_HOST = 'traceguard-e2e.com';
const OPEN_COUNT = 20;

// The page is plain on purpose: the test checks the popup path, not a
// detector. Any score is valid as long as the popup shows the stored one.
const PAGE_HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>TraceGuard E2E</title></head>
  <body><h1>TraceGuard E2E</h1><p>A plain page with no trackers.</p></body>
</html>`;

let context: BrowserContext;
let server: Server;
let siteUrl: string;
let userDataDir: string;
let extensionId: string;

/** Returns the worker for the loaded extension, if it is still alive. */
function currentWorker(context: BrowserContext): Worker | undefined {
    return context.serviceWorkers().find((worker) => worker.url().includes(extensionId));
}

/**
 * Runs `chrome.tabs.create` in the worker. The worker may have been stopped
 * while the previous popup was open, so a missing evaluate target falls back to
 * the worker that Chrome starts for the next event.
 */
async function createPopupTab(context: BrowserContext): Promise<void> {
    const worker = currentWorker(context) ?? await context.waitForEvent('serviceworker');
    await worker.evaluate(async () => {
        await chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/index.html'), active: false });
    });
}

test.beforeAll(async () => {
    server = createServer((request, response) => {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(PAGE_HTML);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    siteUrl = `http://${SITE_HOST}:${port}/`;

    userDataDir = await mkdtemp(path.join(tmpdir(), 'traceguard-e2e-'));
    context = await chromium.launchPersistentContext(userDataDir, {
        channel: 'chromium',
        headless: true,
        args: [
            `--disable-extensions-except=${EXTENSION_PATH}`,
            `--load-extension=${EXTENSION_PATH}`,
            `--host-resolver-rules=MAP ${SITE_HOST} 127.0.0.1`,
            '--no-first-run',
        ],
    });

    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    extensionId = new URL(worker.url()).host;

    // A fresh install has no vault, and the popup closes itself and opens the
    // dashboard if one is missing. Seed an unlocked vault so the popup renders.
    // The key is a fixed 32-byte AES-GCM key; nothing else uses this profile.
    await worker.evaluate(async () => {
        await chrome.storage.local.set({
            cryptoSalt: Array.from({ length: 16 }, (_, index) => index + 1),
            validator: 'traceguard-e2e-validator',
        });
        await chrome.storage.session.set({
            cryptoKeyHex: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
        });
    });
});

test.afterAll(async () => {
    await context?.close();
    if (userDataDir) await rm(userDataDir, { recursive: true, force: true });
    await new Promise<void>((resolve) => server?.close(() => resolve()));
});

test('the popup shows the domain and score in 20 cold opens', async () => {
    const page = await context.newPage();
    await page.goto(siteUrl);

    // Wait for the page analysis to reach the worker. Without this the popup
    // can mount before the site has a stored score.
    await expect.poll(async () => {
        const worker = currentWorker(context);
        if (!worker) return null;
        return worker.evaluate(async () => {
            const { state } = await chrome.storage.local.get('state');
            return state?.currentSite?.domain ?? null;
        });
    }, { timeout: 45_000 }).toBe(SITE_HOST);

    const worker = currentWorker(context) ?? await context.waitForEvent('serviceworker');
    const stored = await worker.evaluate(async () => {
        const { state } = await chrome.storage.local.get('state');
        if (!state?.currentSite) return null;
        return { domain: state.currentSite.domain, wss: state.currentSite.wss };
    });
    expect(stored).not.toBeNull();
    expect(stored!.domain).toBe(SITE_HOST);
    expect(Number.isInteger(stored!.wss)).toBe(true);
    expect(stored!.wss).toBeGreaterThanOrEqual(0);
    expect(stored!.wss).toBeLessThanOrEqual(100);

    for (let open = 0; open < OPEN_COUNT; open++) {
        const opened = context.waitForEvent('page');
        await createPopupTab(context);
        const popup: Page = await opened;
        await expect(popup).toHaveURL(new RegExp(`^chrome-extension://${extensionId}/src/popup/index\\.html`));

        // The domain is the strongest check that this is the site under the
        // page, not a cached site from a previous tab. The score must match the
        // worker's stored number, so a default or rounded value cannot pass.
        await expect(popup.getByText(SITE_HOST, { exact: true })).toBeVisible();
        const scoreText = (await popup.locator('span.text-4xl').innerText()).trim();
        expect(scoreText).toMatch(/^\d{1,3}$/);
        expect(Number(scoreText)).toBe(stored!.wss);

        await popup.close();
    }
});
