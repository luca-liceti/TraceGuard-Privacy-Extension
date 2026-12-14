import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    siteCache: {} as Record<string, { wss: number; lastAnalyzed: number }>,
}))

vi.mock('@/lib/useStorage', () => ({
    useSiteCache: () => ({ siteCache: mocks.siteCache }),
}))

vi.mock('@/components/traceguard/site-details-panel', () => ({
    SiteDetailsPanel: ({ open, domain, wss, safetyLevel }: { open: boolean; domain: string; wss: number; safetyLevel: string }) =>
        open ? <div data-testid="site-details-score">{`${domain}:${wss}:${safetyLevel}`}</div> : null,
}))

import { SiteDetailsProvider, useSiteDetails } from './site-details-context'

function OpenSite() {
    const { openSiteDetails } = useSiteDetails()
    return (
        <button
            type="button"
            onClick={() => openSiteDetails('example.com', {
                visit: { timestamp: 1, wss: 35, safetyLevel: 'critical' },
            })}
        >
            Open
        </button>
    )
}

function renderProvider() {
    render(
        <SiteDetailsProvider>
            <OpenSite />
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
        expect(screen.getByTestId('site-details-score')).toHaveTextContent('example.com:96:excellent')
    })

    it('uses the journal score and level when the site is not cached', () => {
        renderProvider()
        expect(screen.getByTestId('site-details-score')).toHaveTextContent('example.com:35:critical')
    })
})
