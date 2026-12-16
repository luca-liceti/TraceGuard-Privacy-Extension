import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    siteCache: {} as Record<string, { wss: number; lastAnalyzed: number | string }>,
}))

vi.mock('@/lib/useStorage', () => ({
    useSiteCache: () => ({ siteCache: mocks.siteCache }),
}))

vi.mock('@/components/traceguard/site-details-panel', () => ({
    SiteDetailsPanel: ({
        open,
        domain,
        wss,
        safetyLevel,
        timestamp,
        siteData,
        legacyDetails,
    }: {
        open: boolean
        domain: string
        wss: number | null
        safetyLevel: string | null
        timestamp: number | null
        siteData: unknown
        legacyDetails?: unknown
    }) =>
        open ? (
            <div data-testid="site-details-score">
                {[
                    domain,
                    wss ?? 'none',
                    safetyLevel ?? 'none',
                    timestamp ?? 'none',
                    siteData ? 'cached' : 'nocache',
                    legacyDetails ? 'legacy' : 'nolegacy',
                ].join(':')}
            </div>
        ) : null,
}))

import { SiteDetailsProvider, useSiteDetails } from './site-details-context'

function OpenSite({ withVisit = true }: { withVisit?: boolean }) {
    const { openSiteDetails } = useSiteDetails()
    return (
        <button
            type="button"
            onClick={() => openSiteDetails('example.com', withVisit ? {
                visit: {
                    timestamp: 1,
                    wss: 35,
                    safetyLevel: 'critical',
                    details: { tracking: { details: { count: 0 } } },
                },
            } : undefined)}
        >
            Open
        </button>
    )
}

function renderProvider(withVisit = true) {
    render(
        <SiteDetailsProvider>
            <OpenSite withVisit={withVisit} />
        </SiteDetailsProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
}

beforeEach(() => {
    mocks.siteCache = {}
})

describe('SiteDetailsProvider', () => {
    it('prefers the live cache score and level over an older journal row', () => {
        mocks.siteCache = { 'example.com': { wss: 96, lastAnalyzed: 2 } }
        renderProvider()
        expect(screen.getByTestId('site-details-score')).toHaveTextContent('example.com:96:excellent:2:cached:legacy')
    })

    it('uses the journal score and level when the site is not cached', () => {
        renderProvider()
        expect(screen.getByTestId('site-details-score')).toHaveTextContent('example.com:35:critical:1:nocache:legacy')
    })

    it('passes cached analysis to the panel when opened with only a domain', () => {
        mocks.siteCache = { 'example.com': { wss: 72, lastAnalyzed: 1_700_000_000_000 } }
        renderProvider(false)
        expect(screen.getByTestId('site-details-score')).toHaveTextContent(
            'example.com:72:good:1700000000000:cached:nolegacy',
        )
    })

    it('does not invent a score or status when neither the cache nor a visit has the site', () => {
        renderProvider(false)
        expect(screen.getByTestId('site-details-score')).toHaveTextContent('example.com:none:none:none:nocache:nolegacy')
    })

    it('reads an ISO lastAnalyzed date from the cache', () => {
        mocks.siteCache = {
            'example.com': { wss: 55, lastAnalyzed: '2026-12-14T10:00:00.000Z' },
        }
        renderProvider(false)
        expect(screen.getByTestId('site-details-score')).toHaveTextContent(
            `example.com:55:fair:${Date.parse('2026-12-14T10:00:00.000Z')}:cached:nolegacy`,
        )
    })
})
