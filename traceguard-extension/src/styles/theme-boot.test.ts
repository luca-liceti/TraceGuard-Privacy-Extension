import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const entries = ['dashboard', 'popup', 'sidepanel'] as const;

function read(path: string): string {
    return readFileSync(join(process.cwd(), path), 'utf8');
}

describe('pre-paint theme and reduced motion', () => {
    for (const entry of entries) {
        it(`${entry} applies the theme before React mounts`, () => {
            const source = read(`src/${entry}/main.tsx`);
            const call = source.indexOf(`applyInitialTheme('${entry}')`);
            const mount = source.indexOf('ReactDOM.createRoot');

            expect(call).toBeGreaterThanOrEqual(0);
            expect(mount).toBeGreaterThan(call);
            expect(source).toContain("from '@/lib/apply-initial-theme'");
            expect(source).toContain(`applyInitialTheme('${entry}')`);
        });

        it(`${entry} disables the startup spinner for reduced motion`, () => {
            const html = read(`src/${entry}/index.html`);

            expect(html).toContain('@media (prefers-reduced-motion: reduce)');
            expect(html).toContain('animation: none;');
        });
    }
});
