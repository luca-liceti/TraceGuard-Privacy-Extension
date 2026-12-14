/**
 * The PII card says what the ledger already knows before the user answers.
 * While the vault is locked the ledger cannot be read, and the line used to
 * disappear, which reads the same as "nothing is known". These tests pin the
 * three states: locked (say so), unlocked with a context (report it), and
 * unlocked with no ledger yet (no line).
 */
import '@/lib/i18n';
import { describe, expect, it } from 'vitest';
import { encryptData, generateAesKey } from '../lib/crypto';
import { formatPIILedgerNote, piiLedgerNote } from './index';

const LOCKED_NOTE = 'History is unavailable while the vault is locked. Unlock to see who else holds this.';

describe('formatPIILedgerNote', () => {
    it('says the history is unavailable while the vault is locked', () => {
        expect(formatPIILedgerNote(null, 'email', true)).toBe(LOCKED_NOTE);
    });

    it('keeps the line even when a locked vault has no ledger context', () => {
        expect(formatPIILedgerNote(undefined, 'password', true)).toBe(LOCKED_NOTE);
    });

    it('reports what the unlocked ledger knows', () => {
        expect(formatPIILedgerNote({ siteHasField: true, otherHolders: 0, otherFields: [] }, 'email', false))
            .toBe('This site already has your email.');
    });

    it('drops the line only when an unlocked ledger was never written', () => {
        expect(formatPIILedgerNote(null, 'email', false)).toBeUndefined();
    });
});

describe('piiLedgerNote', () => {
    it('says unavailable when a vault exists but is locked', async () => {
        await chrome.storage.local.set({ cryptoSalt: [1, 2, 3, 4], validator: 'validator' });

        expect(await piiLedgerNote(null, 'alpha.example', 'email')).toBe(LOCKED_NOTE);
    });

    it('reads the plaintext ledger before a vault exists', async () => {
        await chrome.storage.local.set({ crossSiteExposure: { email: ['alpha.example'] } });

        expect(await piiLedgerNote(null, 'alpha.example', 'email'))
            .toBe('This site already has your email.');
    });

    it('has no line when there is no vault and no ledger', async () => {
        expect(await piiLedgerNote(null, 'alpha.example', 'email')).toBeUndefined();
    });

    it('reads the encrypted ledger once unlocked', async () => {
        const key = await generateAesKey();
        await chrome.storage.local.set({
            cryptoSalt: [1, 2, 3, 4],
            validator: 'validator',
            crossSiteExposure: await encryptData(key, { email: ['alpha.example'] }),
        });

        expect(await piiLedgerNote(key, 'alpha.example', 'email'))
            .toBe('This site already has your email.');
    });
});
