import { render, screen } from '@testing-library/react'
import '@/lib/i18n'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/components/chart-area-interactive', () => ({
    ChartAreaInteractive: () => <div data-testid="score-history" />,
}))
vi.mock('@/components/radial-chart-score', () => ({
    RadialChartScore: () => <div data-testid="privacy-score" />,
}))
vi.mock('@/components/section-cards', () => ({
    SectionCards: () => <div data-testid="metric-tiles" />,
}))
vi.mock('@/components/data-table', () => ({
    DataTable: () => <div data-testid="visits-table" />,
}))
vi.mock('@/components/sidepanel/summary-card', () => ({
    SummaryCard: () => <div data-testid="summary" />,
}))
vi.mock('@/lib/useStorage', () => ({
    useActivityLogs: () => [],
    useDetectorLogs: () => [],
    useLocalPolicyGrades: () => ({}),
    useSiteCache: () => ({ siteCache: {} }),
}))

import OverviewPage from './overview'

describe('overview layout', () => {
    it('places the three metric tiles below the score and history charts', () => {
        render(
            <MemoryRouter>
                <OverviewPage />
            </MemoryRouter>,
        )

        const score = screen.getByTestId('privacy-score')
        const history = screen.getByTestId('score-history')
        const tiles = screen.getByTestId('metric-tiles')

        expect(score.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(history.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
})
