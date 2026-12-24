import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '@/lib/i18n'
import { SiteGradesSummary } from './site-grades'

describe('SiteGradesSummary', () => {
    it('shows each grade with its scale, band, and bar width', () => {
        const { container } = render(<SiteGradesSummary safety={100} data={61} />)

        expect(screen.getByText('Safe from scams')).toBeInTheDocument()
        expect(screen.getByText('Respects your data')).toBeInTheDocument()
        expect(screen.getByText('100')).toBeInTheDocument()
        expect(screen.getByText('Excellent')).toBeInTheDocument()
        expect(screen.getByText('61')).toBeInTheDocument()
        expect(screen.getByText('Good')).toBeInTheDocument()
        expect(screen.getAllByText('/ 100')).toHaveLength(2)

        const bars = container.querySelectorAll('dl div[aria-hidden="true"] > div')
        expect(bars).toHaveLength(2)
        expect(bars[0]).toHaveStyle({ width: '100%' })
        expect(bars[1]).toHaveStyle({ width: '61%' })
    })

    it('names a missing grade instead of showing a question mark', () => {
        const { container } = render(<SiteGradesSummary safety={null} data={80} />)

        expect(screen.getByText('No score')).toBeInTheDocument()
        expect(screen.queryByText('?')).not.toBeInTheDocument()
        expect(screen.getByText('Excellent')).toBeInTheDocument()

        const bars = container.querySelectorAll('dl div[aria-hidden="true"] > div')
        expect(bars[0]).toHaveStyle({ width: '0%' })
        expect(bars[1]).toHaveStyle({ width: '80%' })
    })
})
