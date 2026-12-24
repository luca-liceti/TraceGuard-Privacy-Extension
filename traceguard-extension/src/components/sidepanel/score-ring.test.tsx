import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ScoreRing } from './score-ring'

describe('side panel privacy score', () => {
    it('shows the score out of 100 without the open-handover count or since-install note', async () => {
        render(<ScoreRing ups={100} />)

        expect(screen.getByText('Privacy Score')).toBeInTheDocument()
        expect(await screen.findByText('100')).toBeInTheDocument()
        expect(screen.getByText('/ 100')).toBeInTheDocument()
        expect(screen.queryByText(/open handovers/i)).not.toBeInTheDocument()
        expect(screen.queryByText('This browser, since install')).not.toBeInTheDocument()
    })
})
