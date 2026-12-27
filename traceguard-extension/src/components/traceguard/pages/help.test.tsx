import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import '@/lib/i18n';
import HelpPage from './help';

function renderHelp() {
    return render(
        <MemoryRouter>
            <HelpPage />
        </MemoryRouter>,
    );
}

function search(value: string) {
    fireEvent.change(screen.getByPlaceholderText('Search help, scores, settings, or troubleshooting'), {
        target: { value },
    });
}

describe('HelpPage search', () => {
    it('finds the permission transparency cards when searching permissions', () => {
        renderHelp();
        search('permissions');

        expect(screen.getByText('Permission Transparency')).toBeInTheDocument();
        expect(screen.getByText('Website access')).toBeInTheDocument();
        expect(screen.queryByText('Try another search term or clear your search.')).not.toBeInTheDocument();
    });

    it('keeps every permission card visible when the heading matches', () => {
        renderHelp();
        search('permission transparency');

        expect(screen.getByText('Website access')).toBeInTheDocument();
        expect(screen.getByText('Optional requests')).toBeInTheDocument();
    });

    it('finds the domain age help entry by name', () => {
        renderHelp();
        search('domain age');

        expect(screen.getByText('What does domain age change?')).toBeInTheDocument();
    });

    it('finds the Privacy setup points help entry by name', () => {
        renderHelp();
        search('setup points');

        expect(screen.getByText('What are Privacy setup points?')).toBeInTheDocument();
    });

    it('names the domain age lookup in the network data answer', () => {
        renderHelp();
        fireEvent.click(screen.getByText('Does TraceGuard send my browsing data to a server?'));

        expect(screen.getByText(/domain age lookup sends one to RDAP/)).toBeInTheDocument();
    });

    it('finds the report-company guide by its content', () => {
        renderHelp();
        search('deletion request');

        expect(screen.getByText('Report a company that ignores your deletion request')).toBeInTheDocument();
    });
});
