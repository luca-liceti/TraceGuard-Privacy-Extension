// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyInitialTheme } from './apply-initial-theme';

describe('applyInitialTheme', () => {
    const store = new Map<string, string>();
    const localStorageStub = {
        clear: () => store.clear(),
        getItem: (key: string) => store.get(key) ?? null,
        key: () => null,
        length: 0,
        removeItem: (key: string) => store.delete(key),
        setItem: (key: string, value: string) => store.set(key, String(value)),
    };

    beforeEach(() => {
        store.clear();
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorageStub });
        Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorageStub });
        document.documentElement.className = '';
        Object.defineProperty(window, 'matchMedia', {
            configurable: true,
            value: vi.fn(() => ({ matches: false })),
        });
    });

    it('applies the saved dark theme and mirrors it for the pre-paint script', async () => {
        await chrome.storage.local.set({ settings: { theme: 'dark' } });
        applyInitialTheme('dashboard');

        expect(document.documentElement.classList.contains('dark')).toBe(true);
        expect(window.localStorage.getItem('theme')).toBe('dark');
    });

    it('follows the OS preference for system and mirrors that choice', async () => {
        (window.matchMedia as unknown as ReturnType<typeof vi.fn>).mockReturnValue({ matches: true });
        await chrome.storage.local.set({ settings: { theme: 'system' } });
        applyInitialTheme('popup');

        expect(document.documentElement.classList.contains('dark')).toBe(true);
        expect(window.localStorage.getItem('theme')).toBe('system');
    });
});
