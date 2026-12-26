import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { SiteDetailsProvider, useSiteDetails } from './site-details-context'
import '@/lib/i18n'

function Trigger() {
    const { openSiteDetails } = useSiteDetails()
    return (
        <button type="button" onClick={() => openSiteDetails('example.com')}>
            View details: example.com
        </button>
    )
}

describe('SiteDetailsProvider', () => {
    it('returns focus to the opener after the site details panel closes', async () => {
        render(
            <SiteDetailsProvider>
                <Trigger />
            </SiteDetailsProvider>
        )
        const trigger = screen.getByRole('button', { name: 'View details: example.com' })
        trigger.focus()
        fireEvent.click(trigger)
        await screen.findByRole('dialog')

        fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
        await waitFor(() => expect(trigger).toHaveFocus())
    })
})
