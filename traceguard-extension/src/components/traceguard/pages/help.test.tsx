import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '@/lib/i18n'
import HelpPage from './help'

function searchFor(value: string) {
    fireEvent.change(screen.getByRole('textbox', { name: 'Search help' }), {
        target: { value },
    })
}

describe('Help search', () => {
    it.each([
        ['tabs', 'Tabs and side panel'],
        ['storage', 'Local storage'],
        ['requests', 'Optional requests'],
        ['website access', 'Website access'],
    ])('finds permission transparency content for "%s"', (query, itemTitle) => {
        render(<HelpPage />)
        searchFor(query)

        const section = screen.getByRole('region', { name: 'Permission Transparency' })
        expect(within(section).getByText(itemTitle)).toBeInTheDocument()
    })

    it('shows the whole permission section when the general permission description matches', () => {
        render(<HelpPage />)
        searchFor('permission')

        const section = screen.getByRole('region', { name: 'Permission Transparency' })
        expect(within(section).getByText('Website access')).toBeInTheDocument()
        expect(within(section).getByText('Tabs and side panel')).toBeInTheDocument()
        expect(within(section).getByText('Local storage')).toBeInTheDocument()
        expect(within(section).getByText('Optional requests')).toBeInTheDocument()
    })

    it('shows the no-results state when no guide or permission item matches', () => {
        render(<HelpPage />)
        searchFor('copy diagnostics')

        expect(screen.queryByRole('region', { name: 'Permission Transparency' })).not.toBeInTheDocument()
        expect(screen.getByText('No results found')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Clear Search' })).toBeInTheDocument()
    })

    it('does not tell users to copy diagnostics from Settings About', () => {
        render(<HelpPage />)
        searchFor('blank')

        const question = screen.getByText('The side panel or popup is blank')
        fireEvent.click(question)

        expect(screen.getByText(/open Settings → About and turn on Diagnostics to see the recorded error/)).toBeInTheDocument()
        expect(screen.queryByText(/copy diagnostics/i)).not.toBeInTheDocument()
    })

    it('filters permission items rather than rendering unmatched permissions when searching', () => {
        render(<HelpPage />)
        searchFor('alarms')

        const section = screen.getByRole('region', { name: 'Permission Transparency' })
        expect(within(section).getByText('Alarms')).toBeInTheDocument()
        expect(within(section).queryByText('Website access')).not.toBeInTheDocument()
    })
})

