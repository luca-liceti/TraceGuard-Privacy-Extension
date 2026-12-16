import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAFETY_CONFIGS, STATUS_CONFIGS } from '../lib/risk-utils';
import { getIndicatorTextColor, getRiskLevelBadge } from '../lib/theme-utils';

const css = readFileSync(join(process.cwd(), 'src/styles/globals.css'), 'utf8');

interface Oklch {
    l: number;
    c: number;
    h: number;
}

function block(selector: string): Record<string, Oklch> {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThanOrEqual(0);
    const open = css.indexOf('{', start);
    const close = css.indexOf('\n  }', open);
    const body = css.slice(open + 1, close);
    const tokens: Record<string, Oklch> = {};
    for (const match of body.matchAll(/--([a-z-]+):\s*oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/g)) {
        tokens[match[1]] = { l: Number(match[2]), c: Number(match[3]), h: Number(match[4]) };
    }
    return tokens;
}

function toSrgb({ l, c, h }: Oklch): [number, number, number] {
    const radians = (h * Math.PI) / 180;
    const a = c * Math.cos(radians);
    const b = c * Math.sin(radians);
    const lPrime = l + 0.3963377774 * a + 0.2158037573 * b;
    const mPrime = l - 0.1055613458 * a - 0.0638541728 * b;
    const sPrime = l - 0.0894841775 * a - 1.291485548 * b;
    const lp = lPrime ** 3;
    const mp = mPrime ** 3;
    const sp = sPrime ** 3;
    const linear = [
        4.0767416621 * lp - 3.3077115913 * mp + 0.2309699292 * sp,
        -1.2684380046 * lp + 2.6097574011 * mp - 0.3413193965 * sp,
        -0.0041960863 * lp - 0.7034186147 * mp + 1.707614701 * sp,
    ];
    return linear.map((value) => {
        const channel = Math.min(1, Math.max(0, value));
        return channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055;
    }) as [number, number, number];
}

function luminance(color: [number, number, number]): number {
    const [r, g, b] = color.map((value) => {
        const channel = Math.min(1, Math.max(0, value));
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Oklch, b: Oklch): number {
    const first = luminance(toSrgb(a));
    const second = luminance(toSrgb(b));
    const lighter = Math.max(first, second);
    const darker = Math.min(first, second);
    return (lighter + 0.05) / (darker + 0.05);
}

describe('semantic text tokens', () => {
    const themes = [
        { name: ':root', tokens: block(':root') },
        { name: '.dark', tokens: block('.dark') },
    ];

    for (const { name, tokens } of themes) {
        for (const token of ['success-text', 'warning-text', 'alert-text', 'destructive-text']) {
            it(`${token} reaches 4.5:1 on background and card in ${name}`, () => {
                expect(tokens[token], token).toBeDefined();
                expect(contrast(tokens[token], tokens.background)).toBeGreaterThanOrEqual(4.5);
                expect(contrast(tokens[token], tokens.card)).toBeGreaterThanOrEqual(4.5);
            });
        }
    }

    it('the light focus ring reaches 3:1 against the background', () => {
        const light = block(':root');
        expect(contrast(light.ring, light.background)).toBeGreaterThanOrEqual(3);
    });

    it('score and risk helpers use the checked semantic text tokens', () => {
        expect(SAFETY_CONFIGS.excellent.color).toBe('text-success-text');
        expect(SAFETY_CONFIGS.good.color).toBe('text-success-text');
        expect(SAFETY_CONFIGS.fair.color).toBe('text-warning-text');
        expect(SAFETY_CONFIGS.poor.color).toBe('text-alert-text');
        expect(SAFETY_CONFIGS.critical.color).toBe('text-destructive-text');
        for (const status of Object.values(STATUS_CONFIGS)) {
            expect(status.color).toMatch(/^text-(success|warning|alert|destructive)-text$/);
        }
        expect(getIndicatorTextColor('success')).toBe('text-success-text');
        expect(getIndicatorTextColor('warning')).toBe('text-warning-text');
        expect(getIndicatorTextColor('error')).toBe('text-destructive-text');
        expect(getRiskLevelBadge('high').extra).toContain('text-destructive-text');
        expect(getRiskLevelBadge('medium').extra).toContain('text-warning-text');
        expect(getRiskLevelBadge('low').extra).toContain('text-success-text');
    });

    it('the semantic helper files contain no raw status text classes', () => {
        const rawStatusText = /text-(?:success|warning|alert|destructive)(?![\w-])/g;
        for (const file of ['src/lib/risk-utils.ts', 'src/lib/theme-utils.ts']) {
            const source = readFileSync(join(process.cwd(), file), 'utf8');
            expect(source.match(rawStatusText), file).toBeNull();
        }
    });
});
