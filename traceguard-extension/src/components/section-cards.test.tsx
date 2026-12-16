import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test } from 'vitest'
import '@/lib/i18n'
import { SectionCards } from './section-cards'
import type { ExposureReport } from '@/lib/exposure'
import type { SiteRiskData } from '@/lib/types'

const report = {
    totals: { domains: 3, organizations: 2, sitesVisited: 3 },
    handedOver: [
        { fieldType: 'email' },
        { fieldType: 'password' },
        { fieldType: 'phone' },
        { fieldType: 'address' },
    ],
    watchers: [],
    hasData: true,
} as unknown as ExposureReport

const siteCache = {
    'a.com': { wss: 90 },
    'b.com': { wss: 40 },
    'c.com': { wss: 55 },
} as unknown as Record<string, SiteRiskData>

function renderCards() {
    return render(
        <MemoryRouter>
            <SectionCards report={report} siteCache={siteCache} threshold={60} />
        </MemoryRouter>,
    )
}

test('shows three actionable tiles and no lifetime tracker counters', () => {
    renderCards()

    const typed = screen.getByText('Sites where you typed data')
    expect(typed.parentElement).toHaveTextContent('3')
    expect(screen.getByRole('link', { name: /Sites where you typed data/ })).toHaveAttribute('href', '/exposure#typed-data')
    // The subtitle names at most three field types, then counts the rest.
    expect(screen.getByText('email, password, phone +1 more')).toBeInTheDocument()

    const companies = screen.getByText('Tracker companies')
    expect(companies.parentElement).toHaveTextContent('2')
    expect(screen.getByRole('link', { name: /Tracker companies/ })).toHaveAttribute('href', '/exposure#tracker-companies')

    const below = screen.getByText('Sites below 60')
    expect(below.parentElement).toHaveTextContent('2')
    expect(screen.getByRole('link', { name: /Sites below 60/ })).toHaveAttribute('href', '/sites?below=1')

    expect(screen.queryByText('Trackers Detected')).not.toBeInTheDocument()
    expect(screen.queryByText('Fingerprinting Attempts')).not.toBeInTheDocument()
})
