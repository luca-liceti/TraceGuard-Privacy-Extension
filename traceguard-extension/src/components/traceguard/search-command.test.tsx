import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import i18n from '@/lib/i18n'
import type { SiteRiskData } from '@/lib/types'
import { SettingsProvider } from './settings-context'

const mocks = vi.hoisted(() => ({
    sites: [] as Array<[string, SiteRiskData]>,
    openSiteDetails: vi.fn(),
}))

vi.mock('@/lib/useStorage', () => ({
    useSiteCache: () => ({ sites: mocks.sites }),
}))

vi.mock('@/components/traceguard/auth-provider', () => ({
    useAuth: () => ({ lock: vi.fn() }),
}))

vi.mock('@/components/traceguard/site-details-context', () => ({
    useSiteDetails: () => ({ openSiteDetails: mocks.openSiteDetails }),
}))

vi.mock('./export-data-dialog', () => ({
    ExportDataDialog: () => null,
}))

vi.mock('@/lib/storage', () => ({
    storage: { clearActivityLogs: vi.fn(), resetScore: vi.fn() },
}))

import { SearchCommand } from './search-command'

beforeEach(() => {
    mocks.sites = Array.from({ length: 59 }, (_, index) => [
        index === 58 ? 'protonmail.com' : `site-${index}.com`,
        {
            wss: 80,
            lastAnalyzed: 59 - index,
            visitCount: index,
        } as unknown as SiteRiskData,
    ])
})

afterEach(async () => {
    await i18n.changeLanguage('en')
})

function renderSearch() {
    return render(
        <MemoryRouter>
            <SettingsProvider>
                <SearchCommand />
            </SettingsProvider>
        </MemoryRouter>,
    )
}

describe('SearchCommand', () => {
    it('shows the three most recent sites and the ten most-visited analyzed sites with rating-only badges', async () => {
        render(
            <MemoryRouter>
                <SettingsProvider>
                    <SearchCommand />
                </SettingsProvider>
            </MemoryRouter>,
        )

        fireEvent.keyDown(document, { key: 'k', ctrlKey: true })

        expect(await screen.findByText('Most Recent Sites')).toBeInTheDocument()
        expect(screen.getByRole('option', { name: /site-0\.com.*Excellent/i })).toBeInTheDocument()
        expect(screen.getByRole('option', { name: /protonmail\.com.*Excellent/i })).toBeInTheDocument()
        expect(screen.queryByRole('option', { name: /site-48\.com/i })).not.toBeInTheDocument()
        const option = screen.getByRole('option', { name: /site-0\.com.*Excellent/i })
        expect(option.textContent).not.toContain('80')
        expect(within(option).getByText('Excellent')).toHaveAttribute('title', 'Safety score: 80/100')
    })

    it('finds cached sites beyond the displayed top-ten list when searching', async () => {
        render(
            <MemoryRouter>
                <SettingsProvider>
                    <SearchCommand />
                </SettingsProvider>
            </MemoryRouter>,
        )

        fireEvent.keyDown(document, { key: 'k', ctrlKey: true })
        fireEvent.change(await screen.findByPlaceholderText('Type a command or search...'), {
            target: { value: 'site-30.com' },
        })

        expect(await screen.findByRole('option', { name: /site-30\.com/i })).toBeInTheDocument()
        expect(screen.queryByText('No results found.')).not.toBeInTheDocument()
    })

    it('names the command dialog for screen readers', async () => {
        renderSearch()

        fireEvent.keyDown(document, { key: 'k', ctrlKey: true })

        const dialog = await screen.findByRole('dialog', { name: 'Search data or settings...' })
        expect(dialog).toBeInTheDocument()
        expect(within(dialog).getByText('Type a command or search...')).toBeInTheDocument()
    })

    it('matches commands when the user searches in the selected language', async () => {
        await i18n.changeLanguage('es')
        renderSearch()

        fireEvent.keyDown(document, { key: 'k', ctrlKey: true })
        fireEvent.change(await screen.findByPlaceholderText('Escribe un comando o busca...'), {
            target: { value: 'Descripción' },
        })

        expect(await screen.findByRole('option', { name: 'Descripción general' })).toBeInTheDocument()
    })

    it('explains the full score reset before running it', async () => {
        renderSearch()

        fireEvent.keyDown(document, { key: 'k', ctrlKey: true })
        fireEvent.click(await screen.findByRole('option', { name: /Reset Privacy Score/ }))

        const dialog = await screen.findByRole('alertdialog')
        expect(within(dialog).getByText(
            'This resets your Privacy Score to 100 and deletes score history, footprint records, recorded personal-info entries, site analysis cache, and unsaved session data. Activity logs stay.',
        )).toBeInTheDocument()
    })
})
