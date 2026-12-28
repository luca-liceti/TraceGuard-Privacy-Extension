/**
 * Regression tests for the Settings modal's less obvious state flows.
 *
 * The modal stays mounted for the life of the dashboard, so its local draft and
 * its cached diagnostics must be refreshed when it opens, not only when the
 * dashboard mounts. Discarding on close must also restore the draft, not just
 * hide the dialog.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/lib/i18n'
import { SettingsProvider, useSettingsModal } from './settings-context'
import { SettingsModal } from './settings-modal'
import { recordError } from '@/lib/diagnostics'

const clearCachedPolicyReports = vi.hoisted(() => vi.fn(async () => {}))

vi.mock('@/components/theme-provider', () => ({
    useTheme: () => ({ setTheme: vi.fn() }),
}))

vi.mock('@/lib/ai/policy-report-cache', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/ai/policy-report-cache')>()),
    clearCachedPolicyReports,
}))

function Harness() {
    const { setSettingsOpen, setActiveTab } = useSettingsModal()
    return (
        <>
            <button
                onClick={() => {
                    setActiveTab('privacy')
                    setSettingsOpen(true)
                }}
            >
                open settings
            </button>
            <button onClick={() => { setActiveTab('about'); setSettingsOpen(true) }}>open about</button>
            <SettingsModal />
        </>
    )
}

async function open(settings: Record<string, unknown> = {}) {
    await chrome.storage.local.set({ settings })
    render(
        <SettingsProvider>
            <Harness />
        </SettingsProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'open settings' }))
    return screen.findByRole('dialog')
}

async function storedSettings(): Promise<Record<string, unknown>> {
    const { settings } = await chrome.storage.local.get('settings')
    return settings as Record<string, unknown>
}

beforeEach(() => {
    clearCachedPolicyReports.mockClear()
})

describe('settings modal', () => {
    it('uses icons for section tabs only, with text actions on the Data and Privacy tabs', async () => {
        await open({ enableLocalSummaries: true })
        const dialog = await screen.findByRole('dialog')

        expect(within(dialog).getByRole('tab', { name: 'Appearance' }).querySelector('svg')).not.toBeNull()
        expect(within(dialog).getByRole('tab', { name: 'Privacy' }).querySelector('svg')).not.toBeNull()

        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'Data' }))
        expect(await within(dialog).findByRole('button', { name: 'Import' })).toBeInTheDocument()
        expect(within(dialog).getByRole('button', { name: 'Export to JSON' })).toBeInTheDocument()
        expect(within(dialog).getByRole('button', { name: 'Delete All Data' }).querySelector('svg')).toBeNull()

        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'Privacy' }))
        expect(await within(dialog).findByRole('button', { name: 'Refresh' })).toBeInTheDocument()
        expect(within(dialog).getByRole('button', { name: 'Refresh' }).querySelector('svg')).toBeNull()
    })

    it('stacks data action rows at desktop widths with natural-width buttons', async () => {
        await open({})
        const dialog = await screen.findByRole('dialog')
        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Data/i }))

        for (const label of ['Export Data', 'Clear Data', 'Reset to Defaults', 'Danger Zone']) {
            const card = within(dialog).getByText(label, { selector: 'label' }).closest('div.rounded-lg')
            expect(card, label).not.toBeNull()
            expect(card, label).toHaveClass('flex-col')
            expect(card, label).not.toHaveClass('flex-wrap')
        }

        const clearCard = within(dialog).getByText('Clear Data', { selector: 'label' }).closest('div.rounded-lg') as HTMLElement
        expect(within(clearCard).getByText('Clear logs, or reset score, site data, setup marks, and domain facts.')).toBeInTheDocument()
        expect(within(clearCard).getByRole('button', { name: 'Clear Activity Logs' })).not.toHaveClass('w-full')
        expect(within(clearCard).getByRole('button', { name: 'Reset Privacy Score' })).not.toHaveClass('w-full')
    })

    it('puts select and switch controls beside their text at desktop widths', async () => {
        await open({})
        const dialog = await screen.findByRole('dialog')
        const rowFor = (label: string) => {
            const card = within(dialog).getByText(label, { selector: 'label' }).closest('div.rounded-lg')
            expect(card, label).not.toBeNull()
            return card as HTMLElement
        }
        const expectBesideOnWide = (label: string) => {
            const card = rowFor(label)
            expect(card, label).toHaveClass('sm:grid-cols-[minmax(0,1fr)_auto]')
            expect(card, label).not.toHaveClass('flex-col')
        }
        const expectBesideAlways = (label: string) => {
            const card = rowFor(label)
            expect(card, label).toHaveClass('grid-cols-[minmax(0,1fr)_auto]')
            expect(card, label).not.toHaveClass('flex-col')
            expect(within(card).getByRole('switch')).toBeInTheDocument()
        }

        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Appearance/i }))
        for (const label of ['Theme', 'Display Mode']) {
            expectBesideOnWide(label)
            expect(within(rowFor(label)).getByRole('combobox')).toBeInTheDocument()
        }

        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Notifications/i }))
        for (const label of ['Alert Level', 'Safety Threshold']) {
            expectBesideOnWide(label)
        }
        expectBesideAlways('Weekly digest')

        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Privacy/i }))
        expectBesideOnWide('Vault Auto-Lock')
        for (const label of [
            'Extension Enabled',
            'Personal Information Detection',
            'Live Rating Lookup',
            'Look up domain age when I visit a site',
            'Local AI Summaries',
            'Local Policy Reports',
        ]) {
            expectBesideAlways(label)
        }

        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Data/i }))
        for (const label of ['Data Retention', 'Ratings Refresh']) {
            expectBesideOnWide(label)
        }

        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /About/i }))
        expectBesideAlways('Diagnostics')
    })

    it('keeps every settings section inside the dialog when it is resized narrow or short', async () => {
        await open({ enableLocalSummaries: true, enableLocalPolicyReports: true })
        const dialog = await screen.findByRole('dialog')
        const tabpanels = within(dialog).getAllByRole('tabpanel')

        expect(tabpanels.every(panel => panel.classList.contains('min-w-0'))).toBe(true)
        expect(dialog.querySelector('.overflow-y-auto')).toHaveClass('overflow-x-hidden')
        expect(dialog.querySelector('[role="tablist"]')?.closest('[role="tabpanel"]')).toBeNull()

        const settingsSections = [...dialog.querySelectorAll('[role="tabpanel"]')]
        expect(settingsSections.every(section => section.classList.contains('w-full'))).toBe(true)
        expect(settingsSections.every(section => section.classList.contains('min-w-0'))).toBe(true)

        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'Allowed and flagged' }))
        const domainEntryGrids = [...dialog.querySelectorAll('#add-whitelist, #add-blacklist')]
            .map(input => input.parentElement)
        expect(domainEntryGrids).toHaveLength(2)
        expect(domainEntryGrids.every(row => row?.classList.contains('grid-cols-[minmax(0,1fr)_auto]'))).toBe(true)

        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'About' }))
        const diagnosticsRow = dialog.querySelector('#dev-mode')?.closest('div.rounded-lg')
        expect(diagnosticsRow).not.toBeNull()
        expect(diagnosticsRow).toHaveClass('grid')
        expect(within(diagnosticsRow as HTMLElement).getByText('Diagnostics')).toBeInTheDocument()
        expect(within(diagnosticsRow as HTMLElement).getByRole('switch', { name: 'Diagnostics' })).toBeInTheDocument()
    })

    it('reverts discarded edits when the modal is closed and reopened', async () => {
        await open({ enablePIIDetection: true })
        const pii = await screen.findByRole('switch', { name: /Personal Information Detection/i })
        fireEvent.click(pii)
        expect(pii).toHaveAttribute('aria-checked', 'false')
        expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument()

        fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
        const confirm = await screen.findByRole('alertdialog')
        fireEvent.click(within(confirm).getByRole('button', { name: /Discard changes/i }))
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

        fireEvent.click(screen.getByRole('button', { name: 'open settings' }))
        const reopened = await screen.findByRole('dialog')
        expect(within(reopened).getByRole('switch', { name: /Personal Information Detection/i }))
            .toHaveAttribute('aria-checked', 'true')
        expect(within(reopened).queryByText(/unsaved changes/i)).not.toBeInTheDocument()
        expect((await storedSettings()).enablePIIDetection).toBe(true)
    })

    it('asks before discarding unsaved changes when the close button is clicked', async () => {
        await open({ enablePIIDetection: true })
        const pii = await screen.findByRole('switch', { name: /Personal Information Detection/i })
        fireEvent.click(pii)

        fireEvent.click(screen.getByRole('button', { name: 'Close' }))

        const confirm = await screen.findByRole('alertdialog')
        expect(confirm).toHaveTextContent(/Discard unsaved changes/i)
    })

    it('shows the model recommendation and picker when reports are enabled without summaries', async () => {
        await open({ enableLocalSummaries: false, enableLocalPolicyReports: true })
        const dialog = await screen.findByRole('dialog')

        expect(within(dialog).getByText('Ollama Model')).toBeInTheDocument()
        expect(await within(dialog).findByRole('region', { name: 'Recommended for this device' })).toBeInTheDocument()
    })

    it('keeps cached policy reports when saving settings while reports remain enabled', async () => {
        await open({ enableLocalPolicyReports: true, enablePIIDetection: true })
        fireEvent.click(await screen.findByRole('switch', { name: /Personal Information Detection/i }))
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

        await waitFor(async () => expect((await storedSettings()).enablePIIDetection).toBe(false))
        expect(clearCachedPolicyReports).not.toHaveBeenCalled()
    })

    it('clears cached policy reports when turning the feature off', async () => {
        await open({ enableLocalPolicyReports: true })
        fireEvent.click(screen.getByRole('switch', { name: /Local policy reports/i }))
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

        await waitFor(async () => expect((await storedSettings()).enableLocalPolicyReports).toBe(false))
        expect(clearCachedPolicyReports).toHaveBeenCalledTimes(1)
    })

    it('clears cached policy reports when resetting to defaults', async () => {
        await open({ enableLocalPolicyReports: true })
        fireEvent.mouseDown(screen.getByRole('tab', { name: /Data/i }))
        fireEvent.click(await screen.findByRole('button', { name: 'Reset to Defaults' }))

        const confirm = await screen.findByRole('alertdialog')
        fireEvent.click(within(confirm).getByRole('button', { name: /Continue/i }))

        await waitFor(async () => expect((await storedSettings()).enableLocalPolicyReports).toBe(false))
        expect(clearCachedPolicyReports).toHaveBeenCalledTimes(1)
    })

    it('describes delete-all as browser data deletion rather than account deletion', async () => {
        await open({})
        fireEvent.mouseDown(screen.getByRole('tab', { name: /Data/i }))
        fireEvent.click(await screen.findByRole('button', { name: 'Delete All Data' }))

        const confirmation = await screen.findByRole('alertdialog')
        expect(within(confirmation).getByText(/all TraceGuard data in this browser/i)).toBeInTheDocument()
        expect(within(confirmation).queryByText(/delete your account/i)).not.toBeInTheDocument()
    })

    it('shows errors recorded after the dashboard mounted, newest first', async () => {
        await open({ devMode: true })
        fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

        await recordError('earlier failure')
        await recordError('late failure observed')

        fireEvent.click(screen.getByRole('button', { name: 'open settings' }))
        const reopened = await screen.findByRole('dialog')
        fireEvent.mouseDown(within(reopened).getByRole('tab', { name: 'About' }))
        const region = within(reopened).getByRole('region', { name: 'Recorded errors' })
        expect(region).toHaveTextContent('late failure observed')
        const messages = [...region.querySelectorAll('p.font-medium')].map(node => node.textContent)
        expect(messages).toEqual(['late failure observed', 'earlier failure'])
        expect(within(reopened).getByText('2 errors')).toBeInTheDocument()
    })

    it('names setup marks and saved facts in the Reset Privacy Score confirmation', async () => {
        await open({})
        const dialog = await screen.findByRole('dialog')
        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Data/i }))
        fireEvent.click(await screen.findByRole('button', { name: 'Reset Privacy Score' }))

        const confirmation = await screen.findByRole('alertdialog')
        expect(confirmation).toHaveTextContent(/setup marks, and domain facts/i)
        expect(confirmation).toHaveTextContent('Logs stay.')
    })

    it('leaves domain age lookup off by default and saves it when turned on', async () => {
        await open({})
        const dialog = await screen.findByRole('dialog')
        fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Privacy/i }))
        const toggle = within(dialog).getByRole('switch', { name: /Look up domain age when I visit a site/i })
        expect(toggle).toHaveAttribute('aria-checked', 'false')

        fireEvent.click(toggle)
        fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }))

        await waitFor(async () => expect((await storedSettings()).domainAgeLookup).toBe(true))
    })

    it('returns focus to the button that opened it after closing', async () => {
        await chrome.storage.local.set({ settings: {} })
        render(
            <SettingsProvider>
                <Harness />
            </SettingsProvider>
        )
        const trigger = screen.getByRole('button', { name: 'open settings' })
        trigger.focus()
        fireEvent.click(trigger)
        await screen.findByRole('dialog')

        fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
        await waitFor(() => expect(trigger).toHaveFocus())
    })
})
