import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import '@/lib/i18n'
import { SectionCards } from './section-cards'

vi.mock('@/lib/useStorage', () => ({
    useExposureReport: () => ({
        report: {
            totals: { domains: 3 },
            handedOver: [{ fieldType: 'email' }],
        },
    }),
}))

test('shows the handover card and no lifetime tracker counters', () => {
    render(
        <MemoryRouter>
            <SectionCards />
        </MemoryRouter>,
    )

    expect(screen.getByText('Sites Holding Your Data')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.queryByText('Trackers Detected')).not.toBeInTheDocument()
    expect(screen.queryByText('Fingerprinting Attempts')).not.toBeInTheDocument()
})
