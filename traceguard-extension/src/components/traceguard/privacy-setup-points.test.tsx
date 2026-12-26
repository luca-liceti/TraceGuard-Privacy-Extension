import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PrivacySetupPointsCard } from './privacy-setup-points'
import '@/lib/i18n'

async function renderCard() {
    render(<PrivacySetupPointsCard />)
    // Tiles stay disabled until the stored marks arrive, so a first click
    // cannot overwrite marks that have not loaded yet.
    const tile = screen.getByRole('button', { name: 'Use a content blocker: 20 points' })
    await waitFor(() => expect(tile).toBeEnabled())
    return tile
}

describe('PrivacySetupPointsCard', () => {
    it('adds 20 points for a marked step and removes them on a second click', async () => {
        const tile = await renderCard()
        expect(tile).toHaveAttribute('aria-pressed', 'false')
        expect(
            screen.getByRole('progressbar', { name: 'Setup points: 0 of 100' })
        ).toBeInTheDocument()
        expect(screen.getByText('0 of 45 points')).toBeInTheDocument()
        expect(screen.getByText('NextDNS or Pi-hole blocks ads before pages load')).toBeInTheDocument()

        fireEvent.click(tile)
        expect(tile).toHaveAttribute('aria-pressed', 'true')
        expect(
            screen.getByRole('progressbar', { name: 'Setup points: 20 of 100' })
        ).toBeInTheDocument()
        expect(screen.getByText('20 of 45 points')).toBeInTheDocument()
        expect(screen.getByText('Marked by you')).toBeInTheDocument()
        await waitFor(async () => {
            expect((await chrome.storage.local.get('setupPointMarks')).setupPointMarks)
                .toEqual(['contentBlocker'])
        })

        fireEvent.click(tile)
        expect(tile).toHaveAttribute('aria-pressed', 'false')
        expect(
            screen.getByRole('progressbar', { name: 'Setup points: 0 of 100' })
        ).toBeInTheDocument()
        await waitFor(async () => {
            expect((await chrome.storage.local.get('setupPointMarks')).setupPointMarks).toEqual([])
        })
    })

    it('shows saved marks and per-group progress when it opens', async () => {
        await chrome.storage.local.set({ setupPointMarks: ['contentBlocker', 'passwordManager'] })
        render(<PrivacySetupPointsCard />)

        await waitFor(() => {
            expect(
                screen.getByRole('progressbar', { name: 'Setup points: 35 of 100' })
            ).toBeInTheDocument()
        })
        expect(screen.getByText('20 of 45 points')).toBeInTheDocument()
        expect(screen.getByText('15 of 35 points')).toBeInTheDocument()
        expect(screen.getByText('0 of 20 points')).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Set up a password manager: 15 points' })
        ).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getAllByText('Marked by you')).toHaveLength(2)
    })
})
