import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/lib/i18n'
import { SettingsGuideCard } from './settings-guide'
import { SettingsProvider, useSettingsModal } from './settings-context'

const mocks = vi.hoisted(() => ({
    settings: null as Record<string, unknown> | null,
}))

vi.mock('@/lib/useStorage', () => ({
    useSettings: () => mocks.settings,
}))

function SettingsState() {
    const { isSettingsOpen, activeTab } = useSettingsModal()
    return <div data-testid="settings-state">{isSettingsOpen ? activeTab : 'closed'}</div>
}

function row(name: string): HTMLElement {
    const li = screen.getByText(name).closest('li')
    if (!li) throw new Error(`No row found for ${name}`)
    return li
}

beforeEach(() => {
    mocks.settings = null
})

describe('SettingsGuideCard', () => {
    it('names the default checks, optional features, and their starting state', () => {
        render(
            <SettingsProvider>
                <SettingsGuideCard />
            </SettingsProvider>
        )

        expect(screen.getByRole('heading', { name: 'Settings guide' })).toBeInTheDocument()
        expect(screen.getByRole('heading', { name: 'On by default' })).toBeInTheDocument()
        expect(screen.getByRole('heading', { name: 'Off by default' })).toBeInTheDocument()
        expect(within(row('Extension Enabled')).getByText('On')).toBeInTheDocument()
        expect(within(row('Personal Information Detection')).getByText('On')).toBeInTheDocument()
        expect(within(row('Live Rating Lookup')).getByText('Off')).toBeInTheDocument()
        expect(within(row('Look up domain age when I visit a site')).getByText('Off')).toBeInTheDocument()
        expect(within(row('Local AI Summaries')).getByText('Off')).toBeInTheDocument()
        expect(within(row('Local Policy Reports')).getByText('Off')).toBeInTheDocument()
        expect(within(row('Diagnostics')).getByText('Off')).toBeInTheDocument()
        expect(screen.getByText(/public registry, which sees your IP address/i)).toBeInTheDocument()
        expect(screen.getByText(/Records local errors until the browser closes/i)).toBeInTheDocument()
    })

    it('shows the current state of settings that were changed', () => {
        mocks.settings = {
            enabled: false,
            enablePIIDetection: true,
            enableCloudTosdr: true,
            domainAgeLookup: true,
            enableLocalSummaries: false,
            enableLocalPolicyReports: true,
            devMode: true,
        }
        render(
            <SettingsProvider>
                <SettingsGuideCard />
            </SettingsProvider>
        )

        expect(within(row('Extension Enabled')).getByText('Off')).toBeInTheDocument()
        expect(within(row('Live Rating Lookup')).getByText('On')).toBeInTheDocument()
        expect(within(row('Look up domain age when I visit a site')).getByText('On')).toBeInTheDocument()
        expect(within(row('Local AI Summaries')).getByText('Off')).toBeInTheDocument()
        expect(within(row('Local Policy Reports')).getByText('On')).toBeInTheDocument()
        expect(within(row('Diagnostics')).getByText('On')).toBeInTheDocument()
    })

    it('opens the Privacy and About tabs from their buttons', () => {
        render(
            <SettingsProvider>
                <SettingsGuideCard />
                <SettingsState />
            </SettingsProvider>
        )

        fireEvent.click(screen.getByRole('button', { name: 'Open Privacy settings' }))
        expect(screen.getByTestId('settings-state')).toHaveTextContent('privacy')

        fireEvent.click(screen.getByRole('button', { name: 'Open About settings' }))
        expect(screen.getByTestId('settings-state')).toHaveTextContent('about')
    })
})
