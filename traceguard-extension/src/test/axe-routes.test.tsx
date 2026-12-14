import axe from 'axe-core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, type ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { SettingsProvider, useSettingsModal } from '@/components/traceguard/settings-context';
import { SiteDetailsProvider } from '@/components/traceguard/site-details-context';
import { NotificationDropdown } from '@/components/traceguard/notifications';
import { SettingsModal } from '@/components/traceguard/settings-modal';
import OverviewPage from '@/components/traceguard/pages/overview';
import ExposurePage from '@/components/traceguard/pages/exposure';
import CompanyPage from '@/components/traceguard/pages/company';
import RankingsPage from '@/components/traceguard/pages/rankings';
import HelpPage from '@/components/traceguard/pages/help';
import PrivacyPolicyPage from '@/components/traceguard/pages/privacy-policy';

afterEach(cleanup);

function OpenSettings() {
    const { setSettingsOpen } = useSettingsModal();
    useEffect(() => setSettingsOpen(true), [setSettingsOpen]);
    return null;
}

function wrap(ui: ReactElement) {
    return (
        <MemoryRouter>
            <SettingsProvider>
                <SiteDetailsProvider>{ui}</SiteDetailsProvider>
            </SettingsProvider>
        </MemoryRouter>
    );
}

async function seriousViolations(container: HTMLElement) {
    const results = await axe.run(container, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
        rules: {
            // jsdom has no layout, so axe cannot measure colors or overlap.
            'color-contrast': { enabled: false },
        },
    });
    return results.violations
        .filter(violation => violation.impact === 'serious' || violation.impact === 'critical')
        .map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`);
}

const routes: Array<[string, ReactElement]> = [
    ['overview', <OverviewPage />],
    ['exposure', <ExposurePage />],
    ['company', <CompanyPage />],
    ['rankings', <RankingsPage />],
    ['help', <HelpPage />],
    ['privacy policy', <PrivacyPolicyPage />],
];

describe('accessibility check', () => {
    it.each(routes)('has no serious axe violations on the %s route', async (_name, page) => {
        const { container } = render(wrap(page));
        expect(await seriousViolations(container)).toEqual([]);
    });

    it('has no serious axe violations in the open notifications panel', async () => {
        await chrome.storage.local.set({
            notifications: [{
                id: 'axe-notification',
                title: 'Tracker found',
                message: 'Three trackers loaded on this page.',
                timestamp: Date.now(),
                read: false,
                severity: 'warning',
            }],
        });
        render(wrap(<NotificationDropdown />));
        const bell = screen.getByRole('button', { name: 'Notifications' });
        fireEvent.pointerDown(bell, { button: 0, ctrlKey: false, pointerType: 'mouse' });
        fireEvent.pointerUp(bell, { button: 0, ctrlKey: false, pointerType: 'mouse' });
        await screen.findByRole('menuitem', { name: /Tracker found/ });

        expect(await seriousViolations(screen.getByRole('menu'))).toEqual([]);
    });

    it('has no serious axe violations in the open settings panel', async () => {
        render(wrap(<><OpenSettings /><SettingsModal /></>));
        await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());

        expect(await seriousViolations(screen.getByRole('dialog'))).toEqual([]);
    });
});
