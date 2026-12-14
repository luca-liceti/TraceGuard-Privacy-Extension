import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { SafetyScoreBar, countWithinDays, riskLevelFor } from './rankings';

describe('SafetyScoreBar', () => {
    it('names the detector and reads the score as a value out of 100', () => {
        render(<SafetyScoreBar label="Tracking" score={42} hasData />);

        const bar = screen.getByRole('progressbar', { name: 'Tracking' });
        expect(bar).toHaveAttribute('aria-valuemin', '0');
        expect(bar).toHaveAttribute('aria-valuemax', '100');
        expect(bar).toHaveAttribute('aria-valuenow', '42');
        expect(bar).toHaveAttribute('aria-valuetext', '42 out of 100');
    });

    it('says No data when the detector has no events', () => {
        render(<SafetyScoreBar label="Cookies" score={0} hasData={false} />);

        const bar = screen.getByRole('progressbar', { name: 'Cookies' });
        expect(bar).toHaveAttribute('aria-valuenow', '0');
        expect(bar).toHaveAttribute('aria-valuetext', 'No data');
    });
});

describe('riskLevelFor', () => {
    it('maps the average safety to the four levels', () => {
        expect(riskLevelFor(80)).toBe('Low');
        expect(riskLevelFor(50)).toBe('Medium');
        expect(riskLevelFor(20)).toBe('High');
        expect(riskLevelFor(19)).toBe('Critical');
    });

    it('returns null when the detector has no events, so it cannot read Low', () => {
        expect(riskLevelFor(null)).toBeNull();
    });
});

describe('countWithinDays', () => {
    const DAY = 86400000;
    const now = Date.UTC(2026, 11, 14);

    it('includes the boundary and excludes older records', () => {
        expect(countWithinDays([
            { timestamp: now },
            { timestamp: now - 30 * DAY },
            { timestamp: now - 30 * DAY - 1 },
        ], now)).toBe(2);
    });
});
