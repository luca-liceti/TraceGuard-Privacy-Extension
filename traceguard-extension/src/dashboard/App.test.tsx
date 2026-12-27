import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import '@/lib/i18n'
import { DeepLinkHandler } from './App'
import { SettingsProvider, useSettingsModal } from '@/components/traceguard/settings-context'

function Probe() {
    const { isSettingsOpen, activeTab, setSettingsOpen } = useSettingsModal()
    const location = useLocation()
    const navigate = useNavigate()
    return (
        <>
            <div data-testid="settings-state">{isSettingsOpen ? activeTab : 'closed'}</div>
            <div data-testid="search">{location.search}</div>
            <button onClick={() => setSettingsOpen(false)}>close settings</button>
            <button onClick={() => navigate('/overview?openSettings=privacy')}>open settings link</button>
        </>
    )
}

describe('DeepLinkHandler', () => {
    it('opens Settings from a link and still opens it on a later link', async () => {
        render(
            <MemoryRouter initialEntries={[{ pathname: '/overview', search: '?openSettings=privacy' }]}>
                <SettingsProvider>
                    <DeepLinkHandler />
                    <Probe />
                </SettingsProvider>
            </MemoryRouter>
        )

        expect(screen.getByTestId('settings-state')).toHaveTextContent('privacy')
        await waitFor(() => expect(screen.getByTestId('search').textContent).toBe(''))

        fireEvent.click(screen.getByRole('button', { name: 'close settings' }))
        expect(screen.getByTestId('settings-state')).toHaveTextContent('closed')

        fireEvent.click(screen.getByRole('button', { name: 'open settings link' }))
        await waitFor(() => expect(screen.getByTestId('settings-state')).toHaveTextContent('privacy'))
        await waitFor(() => expect(screen.getByTestId('search').textContent).toBe(''))
    })
})
