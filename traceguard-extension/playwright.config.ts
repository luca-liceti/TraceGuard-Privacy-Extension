import { defineConfig } from '@playwright/test';

/**
 * The end-to-end suite is one smoke test in `e2e/`. It launches Chromium with
 * the built extension loaded, so `dist/` must exist first: the `pretest:e2e`
 * script builds it.
 *
 * The test opens its own persistent context because Chrome only loads
 * extensions that way, so `use` here only carries timeouts and the reporter.
 */
export default defineConfig({
    testDir: './e2e',
    fullyParallel: false,
    workers: 1,
    timeout: 180_000,
    expect: { timeout: 15_000 },
    reporter: [['list']],
    outputDir: 'test-results',
    use: {
        trace: 'retain-on-failure',
    },
});
