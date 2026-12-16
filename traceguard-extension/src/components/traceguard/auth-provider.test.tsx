// Every entry point loads i18n before rendering. The lock screen has one
// interpolated count, so the test needs the same instance the browser gets.
import '@/lib/i18n';
import { exportKey, generateAesKey } from '@/lib/crypto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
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

        await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Vault Locked' })).toBeTruthy());
        // The lock screen keeps its original single-card layout: the unlock
        // field and one button, with no lock-cost footer under them.
        expect(screen.queryByText('The vault locks when the browser closes. Unlock before closing, or recorded activity is lost.')).toBeNull();
    });

    it('does not offer a dashboard shortcut on the lock screen', async () => {
        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        await waitFor(() => expect(screen.getByText('dashboard-content')).toBeTruthy());
        await chrome.storage.session.remove('cryptoKeyHex');
        await waitFor(() => expect(screen.getByText('Vault Locked')).toBeTruthy());

        expect(screen.queryByRole('button', { name: 'Open dashboard' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Unlock Vault' })).toBeTruthy();
    });

    it('explains what it scores, what it never sees, and when it locks during setup', async () => {
        await chrome.storage.local.clear();

        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        expect(await screen.findByRole('heading', { level: 1, name: 'Secure Your Vault' })).toBeTruthy();
        expect(screen.getByText('TraceGuard scores privacy signals for each site.')).toBeTruthy();
        expect(screen.getByText('It records the type of a form field, never the value you type.')).toBeTruthy();
        expect(screen.getByText('The vault locks when the browser closes or after your auto-lock timeout.')).toBeTruthy();
    });

    it('uses theme tokens for the setup strength bars, not fixed color names', async () => {
        await chrome.storage.local.clear();

        const { container } = render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        fireEvent.change(await screen.findByLabelText('Master Password'), { target: { value: 'Abcdefgh1!' } });

        expect(container.querySelector('.bg-red-500')).toBeNull();
        expect(container.querySelector('.bg-orange-500')).toBeNull();
        expect(container.querySelector('.bg-yellow-500')).toBeNull();
        expect(container.querySelector('.bg-emerald-500')).toBeNull();
        expect(container.querySelector('.bg-destructive')).not.toBeNull();
    });

    it('opens the privacy policy with its updated date in the setup flow', async () => {
        await chrome.storage.local.clear();

        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        fireEvent.click(await screen.findByRole('button', { name: 'Privacy Policy' }));

        expect(screen.getByRole('heading', { level: 1, name: 'TraceGuard Privacy Policy' })).toBeTruthy();
        expect(screen.getByText('Effective date: December 16, 2026')).toBeTruthy();
        expect(screen.getByText('TraceGuard notes the type of sensitive field you type in and can lower your Privacy Score for it. It never reads or saves the value you type.')).toBeTruthy();
        expect(screen.queryByText(/to protect you/i)).toBeNull();
    });

    it('announces setup errors and links them to the fields', async () => {
        await chrome.storage.local.clear();

        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        fireEvent.change(await screen.findByLabelText('Master Password'), { target: { value: 'StrongPass1!' } });
        fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'StrongPass1!' } });
        const submit = screen.getByRole('button', { name: 'Create Vault' });
        fireEvent.submit(submit.closest('form')!);

        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toContain('Name is required');
        const name = screen.getByLabelText('What should we call you?');
        expect(name.getAttribute('aria-invalid')).toBe('true');
        expect(name.getAttribute('aria-describedby')).toBe(alert.id);
    });

    it('announces a password mismatch on the setup fields', async () => {
        await chrome.storage.local.clear();

        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        fireEvent.change(await screen.findByLabelText('What should we call you?'), { target: { value: 'Luca' } });
        fireEvent.change(screen.getByLabelText('Master Password'), { target: { value: 'StrongPass1!' } });
        fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'Different1!' } });
        fireEvent.click(screen.getByRole('button', { name: 'Create Vault' }));

        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toContain('Passwords do not match');
        expect(screen.getByLabelText('Master Password').getAttribute('aria-invalid')).toBe('true');
        expect(screen.getByLabelText('Master Password').getAttribute('aria-describedby')).toBe(alert.id);
    });

    it('announces an incorrect unlock password and marks the field invalid', async () => {
        await chrome.storage.session.remove('cryptoKeyHex');

        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        const field = await screen.findByLabelText('Master Password');
        fireEvent.change(field, { target: { value: 'wrong-password' } });
        fireEvent.click(screen.getByRole('button', { name: 'Unlock Vault' }));

        const alert = await screen.findByRole('alert', {}, { timeout: 3000 });
        expect(alert.textContent).toContain('Incorrect Master Password');
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(field.getAttribute('aria-describedby')).toBe(alert.id);
    });

    it('states the lock cost while the user creates the vault', async () => {
        await chrome.storage.local.clear();

        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        await waitFor(() => expect(screen.getByText('Create Vault')).toBeTruthy());
        expect(screen.getByText('The vault locks when the browser closes. Unlock before closing, or recorded activity is lost.')).toBeTruthy();
    });

    async function lockWithBufferedSites(bufferedSiteCache: Record<string, unknown>) {
        await chrome.storage.session.set({ bufferedSiteCache });
        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );
        await waitFor(() => expect(screen.getByText('dashboard-content')).toBeTruthy());
        await chrome.storage.session.remove('cryptoKeyHex');
        await waitFor(() => expect(screen.getByText('Vault Locked')).toBeTruthy());
    }

    it('says how many visits are waiting to be saved while locked', async () => {
        await lockWithBufferedSites({
            'a.example': { domain: 'a.example', lastAnalyzed: 1, visitCount: 2 },
            'b.example': { domain: 'b.example', lastAnalyzed: 2, visitCount: 1 },
        });

        expect(await screen.findByText('3 visits not saved yet')).toBeTruthy();
    });

    it('uses the singular for one waiting visit', async () => {
        await lockWithBufferedSites({
            'a.example': { domain: 'a.example', lastAnalyzed: 1, visitCount: 1 },
        });

        expect(await screen.findByText('1 visit not saved yet')).toBeTruthy();
    });

    it('shows no pending-visit line when the buffer is empty', async () => {
        await lockWithBufferedSites({});

        expect(screen.queryByText(/not saved yet/)).toBeNull();
    });

    it('says so when the waiting visits cannot be read', async () => {
        const key = await generateAesKey();
        await chrome.storage.session.set({
            bufferKeyHex: await exportKey(key),
            bufferedSiteCache: 'not-a-valid-payload',
        });

        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );
        await waitFor(() => expect(screen.getByText('dashboard-content')).toBeTruthy());
        await chrome.storage.session.remove('cryptoKeyHex');
        await waitFor(() => expect(screen.getByText('Vault Locked')).toBeTruthy());

        expect(await screen.findByText('The visits waiting to be saved could not be read.')).toBeTruthy();
    });

    it('lets the user read the Privacy Policy from the locked vault screen', async () => {
        await chrome.storage.session.remove('cryptoKeyHex');
        render(
            <AuthProvider>
                <div>dashboard-content</div>
            </AuthProvider>
        );

        await screen.findByRole('heading', { level: 1, name: 'Vault Locked' });
        fireEvent.click(screen.getByRole('button', { name: 'Privacy Policy' }));

        expect(screen.getByRole('heading', { level: 1, name: 'TraceGuard Privacy Policy' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: /Back/ }));
        expect(await screen.findByRole('heading', { level: 1, name: 'Vault Locked' })).toBeTruthy();
    });
});

