/**
 * The dashboard layout must render its children on the first render. It used to
 * return null until a `mounted` flag flipped, which only added a blank frame
 * (there is no server render to guard against in this Vite app).
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, it, expect, beforeEach } from 'vitest';
import Layout from './layout';
import { AuthProvider } from './auth-provider';
import { SiteDetailsProvider } from './site-details-context';

function setViewportWidth(width: number) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
}

function renderLayout(initialPath = '/overview') {
    return render(
        <MemoryRouter initialEntries={[initialPath]}>
            <AuthProvider>
                <SiteDetailsProvider>
                    <Layout>
                        <div>page-content</div>
                    </Layout>
                </SiteDetailsProvider>
            </AuthProvider>
        </MemoryRouter>,
    );
}

describe('dashboard layout', () => {
    beforeEach(async () => {
        setViewportWidth(1280);
        // Vault set up and unlocked, so AuthProvider renders its children.
        await chrome.storage.local.set({
            cryptoSalt: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
            validator: 'validator',
        });
        await chrome.storage.session.set({ cryptoKeyHex: 'deadbeef' });
    });

    afterEach(() => {
        setViewportWidth(1024);
    });

    it('renders its children', async () => {
        renderLayout();

        await waitFor(() => expect(screen.getByText('page-content')).toBeTruthy());
    });

    it('marks Your Footprint as the active navigation item on a company page', async () => {
        renderLayout('/company/Google');

        const footprint = await screen.findByRole('link', { name: 'Your Footprint' });
        expect(footprint).toHaveAttribute('aria-current', 'page');
        expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current');
    });

    it('closes the mobile sidebar after a navigation link is used', async () => {
        setViewportWidth(360);
        renderLayout('/overview');
        await screen.findByText('page-content');

        fireEvent.click(screen.getByRole('button', { name: 'Toggle Sidebar' }));
        const sheet = await screen.findByRole('dialog', { name: 'Sidebar' });
        fireEvent.click(within(sheet).getByRole('link', { name: 'Your Footprint' }));

        await waitFor(() => {
            expect(screen.queryByRole('dialog', { name: 'Sidebar' })).not.toBeInTheDocument();
        });

        // Reopen it to confirm the new route is now the current page.
        fireEvent.click(screen.getByRole('button', { name: 'Toggle Sidebar' }));
        const reopened = await screen.findByRole('dialog', { name: 'Sidebar' });
        expect(within(reopened).getByRole('link', { name: 'Your Footprint' })).toHaveAttribute('aria-current', 'page');
    });

    it('keeps search available at 360px with an accessible name', async () => {
        setViewportWidth(360);
        renderLayout();

        const search = await screen.findByRole('button', { name: 'Search data or settings...' });
        expect(search).toHaveAttribute('title', 'Search data or settings...');
        expect(search.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    });
});
