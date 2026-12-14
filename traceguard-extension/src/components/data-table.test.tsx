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
    safetyLevel: 'Good',
    trackers: 1,
    cookies: 2,
    inputs: 'No',
    reputation: 'Clean',
    policy: 'B',
    fingerprintingAttempts: 1,
}

function renderTable() {
    return render(
        <MemoryRouter>
            <DataTable
                data={[visit, { ...visit, id: 'visit-2', timestamp: visit.timestamp + 1_000 }]}
            />
        </MemoryRouter>,
    )
}

beforeEach(() => {
    context.openSiteDetails.mockReset()
    logStorage.getVaultKey.mockClear()
    logStorage.removeDetectorLogs.mockClear()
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

test('asks before deleting a log', async () => {
    renderTable()

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Open menu' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete log' }))

    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('Delete this log?')
    expect(logStorage.removeDetectorLogs).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete log' }))

    await waitFor(() => {
        expect(logStorage.removeDetectorLogs).toHaveBeenCalledTimes(1)
    })
})
