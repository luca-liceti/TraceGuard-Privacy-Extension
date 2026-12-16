import { fireEvent, render, screen } from '@testing-library/react'
import '@/lib/i18n'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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

const resources = vi.hoisted(() => ({
    error: null as string | null,
    empty: false,
    reload: vi.fn(),
}))

vi.mock('@/lib/useStorage', () => {
    const status = () => ({ isLoading: false, error: resources.error, reload: resources.reload })
    const emptyReport = { hasData: false, totals: { domains: 0, organizations: 0, sitesVisited: 0 }, handedOver: [], watchers: [] }
    const report = { hasData: true, totals: { domains: 1, organizations: 1, sitesVisited: 1 }, handedOver: [], watchers: [] }
    return {
        useAppStateState: () => ({ state: resources.empty ? null : { ups: 80 }, ...status() }),
        useScoreHistoryState: () => ({
            history: resources.empty ? [] : [{ timestamp: Date.now(), ups: 80 }],
            ...status(),
        }),
        useDetectorLogsState: () => ({ logs: [], ...status() }),
        useExposureReport: () => ({
            report: resources.empty ? emptyReport : report,
            siteCache: {},
            piiEvents: [],
            ...status(),
        }),
        useSettingsState: () => ({ settings: { wssThreshold: 60 }, ...status() }),
        useLocalPolicyGrades: () => ({}),
    }
})

import OverviewPage from './overview'

function renderPage() {
    return render(
        <MemoryRouter>
            <OverviewPage />
        </MemoryRouter>,
    )
}

beforeEach(() => {
    resources.error = null
    resources.empty = false
    resources.reload.mockClear()
})

describe('overview layout', () => {
    it('places the three metric tiles below the charts and above the summary and activity table', () => {
        renderPage()

        const score = screen.getByTestId('privacy-score')
        const history = screen.getByTestId('score-history')
        const tiles = screen.getByTestId('metric-tiles')
        const summary = screen.getByTestId('summary')
        const table = screen.getByTestId('visits-table')

        expect(score.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(history.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(tiles.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(summary.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('shows an error card with a retry instead of zeros when storage cannot be read', () => {
        resources.error = 'storage unavailable'
        renderPage()

        expect(screen.getByRole('alert')).toHaveTextContent('Could not load your overview')
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        expect(resources.reload).toHaveBeenCalled()
        expect(screen.queryByTestId('metric-tiles')).not.toBeInTheDocument()
    })

    it('shows a page-level empty state when there is nothing to summarize', () => {
        resources.empty = true
        renderPage()

        expect(screen.getByText('No data yet')).toBeInTheDocument()
        expect(screen.queryByTestId('privacy-score')).not.toBeInTheDocument()
    })
})
