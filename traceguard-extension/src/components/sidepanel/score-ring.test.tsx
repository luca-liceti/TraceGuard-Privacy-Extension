import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '@/lib/i18n'
import { ScoreRing } from './score-ring'

describe('side panel privacy score', () => {
    it('shows the score out of 100 with the bar filled to scale', () => {
        render(<ScoreRing ups={100} />)

        expect(screen.getByText('Privacy Score')).toBeInTheDocument()
        expect(screen.getByText('100')).toBeInTheDocument()
        expect(screen.getByText('/ 100')).toBeInTheDocument()
        const bar = screen.getByRole('progressbar', { name: 'Privacy Score' })
        expect(bar).toHaveAttribute('aria-valuemin', '0')
        expect(bar).toHaveAttribute('aria-valuemax', '100')
        expect(bar).toHaveAttribute('aria-valuenow', '100')
        const fill = bar.firstElementChild
        expect(fill).toHaveStyle({ width: '100%' })
        expect(fill).toHaveClass('bg-success')
    })

    it('scales the bar and color to the score band', () => {
        render(<ScoreRing ups={61} />)

        const bar = screen.getByRole('progressbar', { name: 'Privacy Score' })
        expect(bar).toHaveAttribute('aria-valuenow', '61')
        const fill = bar.firstElementChild
        expect(fill).toHaveStyle({ width: '61%' })
        expect(fill).toHaveClass('bg-warning')
    })

    it('omits the open-handover count and since-install note', () => {
        render(<ScoreRing ups={100} />)

        expect(screen.queryByText(/open handovers/i)).not.toBeInTheDocument()
        expect(screen.queryByText('This browser, since install')).not.toBeInTheDocument()
    })
})
