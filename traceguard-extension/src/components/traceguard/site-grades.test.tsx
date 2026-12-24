import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '@/lib/i18n'
import { SiteGradesSummary } from './site-grades'

describe('SiteGradesSummary', () => {
    it('shows only each grade label, score, and scale', () => {
        render(<SiteGradesSummary safety={100} data={61} />)

        expect(screen.getByText('Safe from scams')).toBeInTheDocument()
        expect(screen.getByText('Respects your data')).toBeInTheDocument()
        expect(screen.getByText('100')).toBeInTheDocument()
        expect(screen.getByText('61')).toBeInTheDocument()
        expect(screen.getAllByText('/ 100')).toHaveLength(2)
        expect(screen.queryByText('Excellent')).not.toBeInTheDocument()
        expect(screen.queryByText('Good')).not.toBeInTheDocument()
    })

    it('keeps the two grades side by side', () => {
        const { container } = render(<SiteGradesSummary safety={96} data={90} />)

        const grid = container.querySelector('dl')
        expect(grid).toHaveClass('grid-cols-2')
        expect(grid).not.toHaveClass('grid-cols-1')
    })

    it('shows an optional cap note under the tiles', () => {
        render(<SiteGradesSummary safety={49} data={90} note="Plain HTTP caps Safe from scams at 49." />)

        expect(screen.getByText('Plain HTTP caps Safe from scams at 49.')).toBeInTheDocument()
    })

    it('names a missing grade instead of showing a question mark', () => {
        render(<SiteGradesSummary safety={null} data={80} />)

        expect(screen.getByText('No score')).toBeInTheDocument()
        expect(screen.queryByText('?')).not.toBeInTheDocument()
        expect(screen.getByText('80')).toBeInTheDocument()
        expect(screen.getAllByText('/ 100')).toHaveLength(1)
    })
})
