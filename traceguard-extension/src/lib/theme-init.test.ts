import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applySavedThemeClass } from './theme-init';

function installLocalStorage(): void {
    const store = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
        configurable: true,
        value: {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, value); },
            removeItem: (key: string) => { store.delete(key); },
            clear: () => { store.clear(); },
        },
    });
}

function mockSystemPrefersDark(prefersDark: boolean) {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
        matches: prefersDark,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
    }) as MediaQueryList);
}

describe('applySavedThemeClass', () => {
    beforeEach(() => {
        installLocalStorage();
        document.documentElement.classList.remove('dark');
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('adds dark when the saved theme is dark', () => {
        window.localStorage.setItem('theme', 'dark');
        mockSystemPrefersDark(false);

        applySavedThemeClass();

        expect(document.documentElement.classList.contains('dark')).toBe(true);
    });

    it('stays light when the saved theme is light even if the OS prefers dark', () => {
        window.localStorage.setItem('theme', 'light');
        mockSystemPrefersDark(true);

        applySavedThemeClass();

        expect(document.documentElement.classList.contains('dark')).toBe(false);
    });

    it('follows the OS preference when the saved theme is system', () => {
        window.localStorage.setItem('theme', 'system');
        mockSystemPrefersDark(true);

        applySavedThemeClass();

        expect(document.documentElement.classList.contains('dark')).toBe(true);
    });

    it('stays light when no theme is saved and the OS is light', () => {
        mockSystemPrefersDark(false);

        applySavedThemeClass();

        expect(document.documentElement.classList.contains('dark')).toBe(false);
    });
});
