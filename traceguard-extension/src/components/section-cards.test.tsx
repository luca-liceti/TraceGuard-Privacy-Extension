import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import '@/lib/i18n'
import { SectionCards } from './section-cards'

vi.mock('@/lib/useStorage', () => ({
    useExposureReport: () => ({
        report: {
            totals: { domains: 3, organizations: 2 },
            handedOver: [{ fieldType: 'email' }],
        },
        siteCache: {
            'a.com': { wss: 90 },
            'b.com': { wss: 40 },
            'c.com': { wss: 55 },
        },
    }),
    useSettings: () => ({ wssThreshold: 60 }),
}))

test('shows three actionable tiles and no lifetime tracker counters', () => {
    render(
        <MemoryRouter>
            <SectionCards />
        </MemoryRouter>,
    )

    const holding = screen.getByText('Sites holding your data')
    expect(holding.parentElement).toHaveTextContent('3')
    expect(screen.getByRole('link', { name: /Sites holding your data/ })).toHaveAttribute('href', '/exposure')

    const companies = screen.getByText('Tracker companies')
    expect(companies.parentElement).toHaveTextContent('2')
    expect(screen.getByRole('link', { name: /Tracker companies/ })).toHaveAttribute('href', '/exposure')

    const below = screen.getByText('Sites below 60')
    expect(below.parentElement).toHaveTextContent('2')
    expect(screen.getByRole('link', { name: /Sites below 60/ })).toHaveAttribute('href', '/rankings')

    expect(screen.queryByText('Trackers Detected')).not.toBeInTheDocument()
    expect(screen.queryByText('Fingerprinting Attempts')).not.toBeInTheDocument()
})
