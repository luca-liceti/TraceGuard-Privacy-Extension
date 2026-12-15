/**
 * =============================================================================
 * FOOTPRINT LEDGER
 * =============================================================================
 *
 * The page answers two questions: which sites hold personal data, and which of
 * those sites need a look. These tests pin the parts that make the answer
 * trustworthy:
 *
 * 1. The same site appears once, with every kind of data it holds.
 * 2. The review filter and the domain search narrow the ledger, and the empty
 *    result is the shared EmptyState.
 * 3. The allow control writes the same allow list the settings screen edits,
 *    shows its state, and a second click takes it back.
 * 4. A tracker company opens its full page, and each site opens the details
 *    panel.
 * =============================================================================
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { SiteDetailsProvider } from '@/components/traceguard/site-details-context'
import { buildExposureReport } from '@/lib/exposure'
import CompanyPage from './company'
import ExposurePage, { buildSiteSummaries } from './exposure'

const DAY = 24 * 60 * 60 * 1000

function site(domain: string, overrides: Record<string, unknown> = {}) {
    return {
        domain,
        wss: 80,
        breakdown: { reputation: 80, tracking: 80, cookies: 80, input: 80, policy: 80 },
        lastAnalyzed: Date.now() - DAY,
        visitCount: 5,
        ...overrides,
    }
}

function trackedSite(domain: string, organization: string) {
    return site(domain, {
        enrichedDetails: {
            trackers: {
                items: [{ organization, category: 'advertising' }],
                summary: { total: 1, active: 1, blockedByBrowser: 0, byCategory: {} },
            },
        },
    })
}

async function seed(options: {
    exposure: Record<string, string[]>
    siteCache?: Record<string, unknown>
    whitelist?: string[]
}) {
    await chrome.storage.local.set({
        crossSiteExposure: options.exposure,
        piiDetections: [],
        // The cache is read from its shards, not the legacy blob. The shard
        // number only picks a bucket, so one shard is enough for the fixture.
        'siteCache:v1:00': options.siteCache ?? {},
        settings: { whitelist: options.whitelist ?? [] },
    })
}

function renderPage() {
    // The page reads the allow list through useSettings and reports the result
    // through a toast, so both providers have to be present as they are in the
    // dashboard.
    return render(
        <MemoryRouter initialEntries={['/exposure']}>
            <Toaster>
                <SiteDetailsProvider>
                    <Routes>
                        <Route path="/exposure" element={<ExposurePage />} />
                        <Route path="/company/:organization" element={<CompanyPage />} />
                    </Routes>
                </SiteDetailsProvider>
            </Toaster>
        </MemoryRouter>
    )
}

async function storedWhitelist(): Promise<string[]> {
    const { settings } = await chrome.storage.local.get('settings')
    return (settings as { whitelist?: string[] } | undefined)?.whitelist ?? []
}

describe('buildSiteSummaries', () => {
    it('merges every data type into one row per site and keeps the strongest warning', () => {
        const report = buildExposureReport({
            exposure: {
                email: ['once.com', 'safe.com'],
                password: ['once.com'],
            },
            siteCache: {
                'once.com': site('once.com', { visitCount: 1, wss: 30 }) as never,
                'safe.com': site('safe.com', { visitCount: 12, wss: 92 }) as never,
            },
            now: Date.now(),
        })

        const summaries = buildSiteSummaries(report)

        expect(summaries).toHaveLength(2)
        const once = summaries.find(summary => summary.domain === 'once.com')!
        expect(once.fieldTypes.sort()).toEqual(['email', 'password'])
        expect(once.surprising).toBe(true)
        expect(once.reasons).toContain('single-visit')
        // The site that needs a look leads, even though it holds fewer types.
        expect(summaries[0].domain).toBe('once.com')
    })
})

describe('personal-info count label', () => {
    it('says the count covers only the last 100 entries', async () => {
        await seed({
            exposure: { email: ['once.com'] },
            siteCache: { 'once.com': site('once.com', { visitCount: 1 }) },
        })
        await chrome.storage.local.set({
            piiDetections: [{
                timestamp: Date.now(),
                site: 'once.com',
                fieldType: 'email',
                sensitivity: 'MEDIUM',
                siteWSS: 80,
                scoreImpact: -1,
            }],
        })
        renderPage()

        expect(await screen.findByText('Up to the last 100 entries.')).toBeInTheDocument()
    })
})

describe('footprint summary', () => {
    it('counts sites, data types, and entries that need a review', async () => {
        await seed({
            exposure: { email: ['a.com', 'b.com'], card: ['c.com'] },
        })
        renderPage()

        const summary = await screen.findByRole('region', { name: 'Footprint summary' })

        const sites = within(summary).getByText('Sites that received data')
        expect(within(sites.parentElement as HTMLElement).getByText('3')).toBeInTheDocument()

        const types = within(summary).getByText('Data types handed over')
        expect(within(types.parentElement as HTMLElement).getByText('2')).toBeInTheDocument()

        // No site is in the cache, so all three entries are flagged as forgotten.
        const review = within(summary).getByText('Sites to review')
        expect(within(review.parentElement as HTMLElement).getByText('3')).toBeInTheDocument()
    })
})

describe('site ledger', () => {
    it('filters by review state and domain search', async () => {
        await seed({
            exposure: {
                email: ['flagged.com'],
                password: ['flagged.com', 'safe.com'],
            },
            siteCache: {
                'flagged.com': site('flagged.com', { visitCount: 1, wss: 30 }),
                'safe.com': site('safe.com', { visitCount: 12, wss: 92 }),
            },
        })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Sites holding your data' })
        expect(within(region).getByRole('button', { name: 'View details: flagged.com' })).toBeInTheDocument()
        expect(within(region).getByRole('button', { name: 'View details: safe.com' })).toBeInTheDocument()

        fireEvent.click(within(region).getByRole('radio', { name: /Needs review/ }))

        await waitFor(() => {
            expect(within(region).queryByRole('button', { name: 'View details: safe.com' })).not.toBeInTheDocument()
        })
        expect(within(region).getByRole('button', { name: 'View details: flagged.com' })).toBeInTheDocument()

        fireEvent.change(within(region).getByRole('textbox', { name: 'Search domains' }), {
            target: { value: 'nothing' },
        })
        expect(await within(region).findByText('No matching sites')).toBeInTheDocument()
    })

    it('opens a company page with its sites and the data entered there', async () => {
        await seed({
            exposure: { email: ['a.com'], password: ['b.com'] },
            siteCache: {
                'a.com': trackedSite('a.com', 'Google LLC'),
                'b.com': trackedSite('b.com', 'Google LLC'),
            },
        })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Tracker companies on your sites' })
        expect(within(region).getByText('Google')).toBeInTheDocument()

        fireEvent.click(within(region).getByRole('button', { name: 'View company: Google' }))

        expect(await screen.findByRole('heading', { name: 'Google', level: 1 })).toBeInTheDocument()
        const sites = screen.getByRole('region', { name: 'Sites it was seen on' })
        expect(within(sites).getByRole('button', { name: 'View details: a.com' })).toBeInTheDocument()
        expect(within(sites).getByRole('button', { name: 'View details: b.com' })).toBeInTheDocument()
        expect(screen.getAllByText('email').length).toBeGreaterThan(0)
        expect(screen.getAllByText('password').length).toBeGreaterThan(0)

        // Each site's badge shows the band word, with the score in the tooltip.
        const badge = within(sites).getAllByText('Excellent')[0]
        expect(badge).toHaveAttribute('title', 'Safety score: 80/100')

        fireEvent.click(within(sites).getByRole('button', { name: 'View details: a.com' }))
        expect(await screen.findByRole('dialog', { name: 'a.com' })).toBeInTheDocument()
    })

    it('fills the Data held column when the ledger and the cache differ by www, and says when a site holds nothing', async () => {
        await seed({
            exposure: { email: ['www.a.com'] },
            siteCache: {
                'a.com': trackedSite('a.com', 'Google LLC'),
                'b.com': trackedSite('b.com', 'Google LLC'),
            },
        })
        renderPage()

        const companies = await screen.findByRole('region', { name: 'Tracker companies on your sites' })
        fireEvent.click(within(companies).getByRole('button', { name: 'View company: Google' }))

        const sites = await screen.findByRole('region', { name: 'Sites it was seen on' })
        const rowFor = (domain: string) => within(sites).getAllByRole('row')
            .find(candidate => within(candidate).queryByRole('button', { name: `View details: ${domain}` }))!

        const filled = within(rowFor('a.com')).getAllByRole('cell')
        expect(within(filled[2]).getByText('email')).toBeInTheDocument()

        const empty = within(rowFor('b.com')).getAllByRole('cell')
        expect(within(empty[2]).getByText('No personal data entered')).toBeInTheDocument()
    })

    it('keeps the review filter in the ledger and drops the extra summary cards', async () => {
        await seed({
            exposure: { email: ['flagged.com'], password: ['flagged.com', 'safe.com'] },
            siteCache: {
                'flagged.com': site('flagged.com', { visitCount: 1, wss: 30 }),
                'safe.com': site('safe.com', { visitCount: 12, wss: 92 }),
            },
        })
        renderPage()

        const ledger = await screen.findByRole('region', { name: 'Sites holding your data' })
        expect(within(ledger).getByRole('radio', { name: /Needs review/ })).toBeInTheDocument()
        expect(screen.queryByRole('region', { name: 'Review status' })).not.toBeInTheDocument()
        expect(screen.queryByRole('region', { name: 'What you handed over' })).not.toBeInTheDocument()
    })

    it('pages the site ledger and returns to the first page on a new search', async () => {
        const exposure: Record<string, string[]> = { email: [] }
        const siteCache: Record<string, unknown> = {}
        for (let index = 1; index <= 12; index++) {
            const domain = `site${String(index).padStart(2, '0')}.example`
            exposure.email.push(domain)
            siteCache[domain] = site(domain)
        }
        await seed({ exposure, siteCache })
        renderPage()

        const ledger = await screen.findByRole('region', { name: 'Sites holding your data' })
        expect(within(ledger).getByText('Showing 1-10 of 12 sites')).toBeInTheDocument()
        expect(within(ledger).getByRole('button', { name: 'View details: site01.example' })).toBeInTheDocument()
        expect(within(ledger).queryByRole('button', { name: 'View details: site11.example' })).not.toBeInTheDocument()

        fireEvent.click(within(ledger).getByRole('button', { name: 'Go to next page' }))

        await waitFor(() => {
            expect(within(ledger).getByText('Showing 11-12 of 12 sites')).toBeInTheDocument()
        })
        expect(within(ledger).queryByRole('button', { name: 'View details: site01.example' })).not.toBeInTheDocument()
        expect(within(ledger).getByRole('button', { name: 'View details: site11.example' })).toBeInTheDocument()

        // A new search resets the table to the first page, or the results would
        // stay on a page number that no longer exists.
        fireEvent.change(within(ledger).getByRole('textbox', { name: 'Search domains' }), {
            target: { value: 'site01' },
        })
        await waitFor(() => {
            expect(within(ledger).getByText('Showing 1-1 of 1 sites')).toBeInTheDocument()
        })
        expect(within(ledger).getByRole('button', { name: 'View details: site01.example' })).toBeInTheDocument()
    })

    it('shows the site count for each data type in the filter', async () => {
        await seed({
            exposure: { email: ['a.com', 'b.com'], password: ['a.com'], 'credit card': ['c.com'] },
        })
        renderPage()

        const filter = await screen.findByRole('combobox', { name: 'Filter by data type' })
        fireEvent.pointerDown(filter, { button: 0, ctrlKey: false, pointerType: 'mouse' })

        expect(await screen.findByRole('option', { name: 'email (2)' })).toBeInTheDocument()
        expect(screen.getByRole('option', { name: 'credit card (1)' })).toBeInTheDocument()
        expect(screen.getByRole('option', { name: 'password (1)' })).toBeInTheDocument()
    })
})

describe('allow control on Your Footprint', () => {
    it('allows a site from its row, and a second click takes it back', async () => {
        await seed({
            exposure: { email: ['once.com'] },
            siteCache: { 'once.com': site('once.com', { visitCount: 1 }) },
        })
        renderPage()

        expect(screen.queryByText('Allowing a site exempts it from the handover penalty. Nothing is deleted.')).not.toBeInTheDocument()
        const allow = await screen.findByRole('button', { name: 'Allow: once.com' })
        expect(allow).toHaveAttribute('aria-pressed', 'false')
        // The control waits for the stored allow list before it accepts a click.
        await waitFor(() => expect(allow).toBeEnabled())
        fireEvent.click(allow)

        await waitFor(async () => expect(await storedWhitelist()).toContain('once.com'))

        // The row follows the stored list, so the label flips without a reload.
        const allowed = await screen.findByRole('button', { name: 'Remove from allow list: once.com' })
        expect(allowed).toHaveAttribute('aria-pressed', 'true')

        fireEvent.click(allowed)
        await waitFor(async () => expect(await storedWhitelist()).not.toContain('once.com'))
        expect(await screen.findByRole('button', { name: 'Allow: once.com' })).toHaveAttribute('aria-pressed', 'false')
    })

    it('keeps the row and its data in place when the allow control is used', async () => {
        // The row is a ledger entry, not a control. Allowing a site must not
        // remove it, hide its data types, or open the details panel.
        await seed({
            exposure: { email: ['once.com'], password: ['once.com'] },
            siteCache: { 'once.com': site('once.com', { visitCount: 1 }) },
        })
        renderPage()

        const allow = await screen.findByRole('button', { name: 'Allow: once.com' })
        await waitFor(() => expect(allow).toBeEnabled())
        fireEvent.click(allow)

        await waitFor(async () => expect(await storedWhitelist()).toContain('once.com'))

        const region = screen.getByRole('region', { name: 'Sites holding your data' })
        expect(within(region).getByRole('button', { name: 'View details: once.com' })).toBeInTheDocument()
        expect(within(region).getByText('email')).toBeInTheDocument()
        expect(within(region).getByText('password')).toBeInTheDocument()
        // The success toast also has role dialog, so look for the site sheet by
        // its title instead of any dialog.
        expect(screen.queryByRole('dialog', { name: 'once.com' })).not.toBeInTheDocument()
    })

    it('removes every entry that vouches for the row, not only the bare host', async () => {
        await seed({
            exposure: { email: ['www.patreon.com'] },
            siteCache: { 'www.patreon.com': site('www.patreon.com') },
            whitelist: ['patreon.com', 'www.patreon.com'],
        })
        renderPage()

        const allowed = await screen.findByRole('button', { name: 'Remove from allow list: www.patreon.com' })
        await waitFor(() => expect(allowed).toBeEnabled())
        fireEvent.click(allowed)

        // Both the parent entry and the exact host have to go. Leaving either
        // one behind would keep the row allowed after the click.
        await waitFor(async () => expect(await storedWhitelist()).toEqual([]))
    })
})
