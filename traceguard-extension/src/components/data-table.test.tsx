import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import '@/lib/i18n'
import { DataTable, type SiteVisit } from './data-table'

const context = vi.hoisted(() => ({ openSiteDetails: vi.fn() }))
const logStorage = vi.hoisted(() => ({
    getVaultKey: vi.fn(async () => null),
    removeDetectorLogs: vi.fn(async () => {}),
}))

vi.mock('@/components/traceguard/site-details-context', () => ({
    useSiteDetails: () => ({ openSiteDetails: context.openSiteDetails }),
}))
vi.mock('@/components/traceguard/export-data-dialog', () => ({
    ExportDataDialog: () => null,
}))
vi.mock('@/lib/storage', () => ({
    storage: {
        getVaultKey: logStorage.getVaultKey,
        removeDetectorLogs: logStorage.removeDetectorLogs,
    },
}))

const visit: SiteVisit = {
    id: 'visit-1',
    domain: 'example.com',
    timestamp: 1_700_000_000_000,
    wss: 80,
    safetyLevel: 'Excellent',
    trackers: 1,
    cookies: 2,
    inputs: 'No',
    reputation: 'Clean',
    policy: 'B',
    fingerprintingAttempts: 1,
}

// The newer visit scored lower, so the grouped row is Good while its average
// WSS is 75. The badge must follow the worst visit's own score, not the average.
const lowerVisit: SiteVisit = {
    ...visit,
    id: 'visit-2',
    timestamp: visit.timestamp + 1_000,
    wss: 70,
    safetyLevel: 'Good',
}

function renderTable() {
    return render(
        <MemoryRouter>
            <DataTable data={[visit, lowerVisit]} />
        </MemoryRouter>,
    )
}

beforeEach(() => {
    context.openSiteDetails.mockReset()
    logStorage.getVaultKey.mockClear()
    logStorage.removeDetectorLogs.mockClear()
})

test('wraps the activity table in a named card region with labelled toolbar buttons', () => {
    renderTable()

    const region = screen.getByRole('region', { name: 'Recent site activity' })
    expect(within(region).getByRole('button', { name: 'Expand All' })).toBeInTheDocument()
    expect(within(region).getByRole('button', { name: 'Export Data' })).toBeInTheDocument()
    expect(within(region).getByRole('textbox', { name: 'Search domains' })).toBeInTheDocument()
})

test('expands a domain with a named button and aria-controls, not a button row', () => {
    renderTable()

    expect(document.querySelector('tr[role="button"]')).toBeNull()

    const toggle = screen.getByRole('button', { name: 'Expand visits for example.com' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveAttribute('aria-controls', 'visit-list-example.com')

    fireEvent.click(toggle)

    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('visit-list-example.com')).not.toBeNull()
})

test('pairs the worst band with its own score in the summary and in each visit row', () => {
    renderTable()

    // Collapsed: the summary badge shows the worst band and the score that
    // produced it, not the 75 average, which would read as a better band.
    const summary = screen.getByText('Good')
    expect(summary).toHaveAttribute('title', 'Safety score: 70/100')

    fireEvent.click(screen.getByRole('button', { name: 'Expand visits for example.com' }))

    const goodBadges = screen.getAllByText('Good')
    expect(goodBadges).toHaveLength(2)
    for (const badge of goodBadges) {
        expect(badge).toHaveAttribute('title', 'Safety score: 70/100')
    }
    expect(screen.getByText('Excellent')).toHaveAttribute('title', 'Safety score: 80/100')
})

test('offers a clear-search action when no domain matches', () => {
    renderTable()

    fireEvent.change(screen.getByRole('textbox', { name: 'Search domains' }), {
        target: { value: 'missing.example' },
    })

    expect(screen.getByText('No matching sites')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByRole('button', { name: 'View details: example.com' })).toBeInTheDocument()
})

test('asks before deleting all logs for a grouped domain', async () => {
    renderTable()

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Open menu: example.com' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete all logs' }))

    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('Delete all 2 logs for example.com?')
    expect(logStorage.removeDetectorLogs).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete all logs' }))

    await waitFor(() => {
        expect(logStorage.removeDetectorLogs).toHaveBeenCalledTimes(1)
    })
})

test('asks before deleting a single expanded visit log', async () => {
    renderTable()

    fireEvent.click(screen.getByRole('button', { name: 'Expand visits for example.com' }))
    const childMenus = screen.getAllByRole('button', { name: 'Open menu: example.com' })
    expect(childMenus.length).toBeGreaterThan(1)

    fireEvent.pointerDown(childMenus[1])
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete log' }))

    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('Delete this log?')
    expect(logStorage.removeDetectorLogs).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete log' }))

    await waitFor(() => {
        expect(logStorage.removeDetectorLogs).toHaveBeenCalledTimes(1)
    })
})

