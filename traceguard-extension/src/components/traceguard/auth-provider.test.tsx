import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import '@/lib/i18n';
import { storage } from '@/lib/storage';
import { AuthProvider } from './auth-provider';

describe('AuthProvider auto-lock', () => {
    beforeEach(async () => {
        // Vault is already set up and unlocked.
        await chrome.storage.local.set({
            cryptoSalt: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
            validator: 'validator',
        });
        await chrome.storage.session.set({ cryptoKeyHex: 'deadbeef' });
    });

    it('re-locks the UI when the session key is removed (auto-lock)', async () => {
        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        // Unlocked: children are rendered.
        await waitFor(() => expect(screen.getByText('dashboard-content')).toBeTruthy());

        // Simulate the background worker's auto-lock: it removes the key from
        // session storage. This must trigger a re-check and show the lock screen.
        await chrome.storage.session.remove('cryptoKeyHex');

        await waitFor(() => expect(screen.getByText('Vault Locked')).toBeTruthy());
    });
});

describe('AuthProvider setup', () => {
    beforeEach(async () => {
        await chrome.storage.local.clear();
        await chrome.storage.session.clear();
    });

    it('adds the settings welcome notification after the vault is created', async () => {
        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        await screen.findByText('Secure Your Vault');
        fireEvent.change(screen.getByLabelText('What should we call you?'), { target: { value: 'Morgan' } });
        fireEvent.change(screen.getByLabelText('Master Password'), { target: { value: 'MorganPass123!' } });
        fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'MorganPass123!' } });
        fireEvent.click(screen.getByRole('button', { name: 'Create Vault' }));

        let key: CryptoKey | null = null;
        let notifications: Awaited<ReturnType<typeof storage.getNotifications>> = [];
        await waitFor(async () => {
            key = await storage.getVaultKey();
            expect(key).not.toBeNull();
            notifications = await storage.getNotifications(undefined, key);
            expect(notifications).toHaveLength(1);
        }, { timeout: 10000 });
        expect(notifications[0]).toMatchObject({
            title: 'Choose the settings you want',
            actionUrl: '/overview?openSettings=privacy',
            severity: 'info',
        });
        await waitFor(async () => {
            const stored = await chrome.storage.local.get('settingSuggestionsShown');
            expect(stored.settingSuggestionsShown).toEqual(['welcome']);
        });
    });
});
