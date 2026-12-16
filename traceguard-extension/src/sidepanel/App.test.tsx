import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import '@/lib/i18n'
import type { AppState, SiteRiskData } from '@/lib/types'

const mocks = vi.hoisted(() => ({
    state: null as AppState | null,
    currentSite: undefined as SiteRiskData | undefined,
    view: {
        site: undefined as SiteRiskData | undefined,
        restrictedPage: undefined as string | undefined,
        isPending: false,
        syncFailed: false,
        replyIsAhead: false,
    },
}))

vi.mock('@/lib/useStorage', () => ({
    useAppState: () => mocks.state,
    useCurrentSite: () => ({ site: mocks.currentSite, isLoading: false }),
}))
vi.mock('@/hooks/use-active-site-sync', () => ({
    useActiveSiteSync: () => mocks.view,
}))
vi.mock('@/components/traceguard/auth-provider', () => ({
    useAuth: () => ({ lock: vi.fn() }),
}))
vi.mock('@/components/sidepanel/score-ring', () => ({
    ScoreRing: () => <div data-testid="score-ring" />,
}))
vi.mock('@/components/sidepanel/site-details', () => ({
    SiteDetails: ({ currentSite, restrictedPage }: {
        currentSite?: { domain: string }
        restrictedPage?: string
    }) => (
        <div data-testid="site-details">
            {restrictedPage ? `restricted:${restrictedPage}` : currentSite?.domain ?? 'no-site'}
        </div>
    ),
}))
vi.mock('@/components/sidepanel/summary-card', () => ({
    SummaryCard: () => <div data-testid="summary-card" />,
}))

import App from './App'

const staleSite = {
    domain: 'stale.example',
    wss: 72,
    breakdown: { reputation: 100, tracking: 60, cookies: 100, input: 100, policy: 50, fingerprinting: 100 },
    lastAnalyzed: 1000,
} as SiteRiskData

function storedState(): AppState {
    return {
        ups: 72,
        sitesAnalyzed: 1,
        trackersDetected: 0,
        piiEventsCount: 0,
        currentSite: staleSite,
    } as AppState
}

beforeEach(() => {
    mocks.state = storedState()
    mocks.currentSite = staleSite
    mocks.view = {
        site: staleSite,
        restrictedPage: undefined,
        isPending: false,
        syncFailed: false,
        replyIsAhead: false,
    }
})

test('shows the sync failure message instead of a cached stale site', () => {
    mocks.view = { ...mocks.view, syncFailed: true, site: staleSite }

    render(<App />)

    expect(screen.getByText('Could not check this site. Open the dashboard to try again.')).toBeInTheDocument()
    expect(screen.queryByText(/stale\.example/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('site-details')).not.toBeInTheDocument()
    expect(screen.queryByTestId('summary-card')).not.toBeInTheDocument()
})

test('keeps the loading guard and hides the cached site while sync is pending', () => {
    mocks.view = { ...mocks.view, isPending: true, site: staleSite }

    render(<App />)

    expect(screen.getByText('Loading this site')).toBeInTheDocument()
    expect(screen.queryByText(/stale\.example/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('site-details')).not.toBeInTheDocument()
    expect(screen.queryByTestId('summary-card')).not.toBeInTheDocument()
})

test('shows the confirmed synced site after the worker answers', () => {
    const confirmed = { ...staleSite, domain: 'active.example' } as SiteRiskData
    mocks.state = { ...storedState(), currentSite: confirmed } as AppState
    mocks.currentSite = confirmed
    mocks.view = { ...mocks.view, site: confirmed }

    render(<App />)

    expect(screen.getByTestId('site-details')).toHaveTextContent('active.example')
    expect(screen.getByTestId('summary-card')).toBeInTheDocument()
    expect(screen.queryByText('Could not check this site. Open the dashboard to try again.')).not.toBeInTheDocument()
})
