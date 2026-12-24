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

    it('names a missing grade instead of showing a question mark', () => {
        render(<SiteGradesSummary safety={null} data={80} />)

        expect(screen.getByText('No score')).toBeInTheDocument()
        expect(screen.queryByText('?')).not.toBeInTheDocument()
        expect(screen.getByText('80')).toBeInTheDocument()
        expect(screen.getAllByText('/ 100')).toHaveLength(1)
    })
})
