import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '@/lib/i18n'
import { SafetyLevelBadge, StatusBadge } from './status-badge'

describe('status badges', () => {
    it('uses the shared pill shape and semantic tone classes', () => {
        render(<StatusBadge tone="warning">Needs review</StatusBadge>)

        const badge = screen.getByText('Needs review')
        expect(badge).toHaveClass('rounded-full', 'text-xs', 'font-medium', 'border-warning/40')
    })

    it('normalizes a safety level label to its configured casing', () => {
        render(<SafetyLevelBadge level="EXCELLENT" />)

        expect(screen.getByText('Excellent')).toBeInTheDocument()
    })
})
