/**
 * =============================================================================
 * YOUR FOOTPRINT
 * =============================================================================
 *
 * The page answers two questions: which sites hold personal data, and which of
 * those sites need a look. These tests pin the parts that make the answer
 * trustworthy:
 *
 * 1. The header states the analyzed-site basis, and the counts live in the
 *    sections instead of a separate summary tile row.
 * 2. Each site is one numbered row with its data types, reasons, safety band,
 *    last seen date, and allow control. Long lists preview six rows and reveal
 *    the rest on demand.
 * 3. The review filter and the domain search narrow the rows, the data type
 *    filter counts its sites, and the empty result is the shared EmptyState.
 * 4. The allow control writes the same allow list the settings screen edits,
 *    shows its state, and a second click takes it back.
 * 5. A tracker company row opens its full page, and a site row opens the
 *    details panel.
 * =============================================================================
 */
import axe from 'axe-core'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import '@/lib/i18n'
import { Toaster } from '@/components/ui/toast'
import { SiteDetailsProvider } from '@/components/traceguard/site-details-context'
import { buildExposureReport } from '@/lib/exposure'
import { storage } from '@/lib/storage'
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
    piiEvents?: unknown[]
}) {
    await chrome.storage.local.set({
        crossSiteExposure: options.exposure,
        piiDetections: options.piiEvents ?? [],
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

describe('site ledger', () => {
    it('states the analyzed-site basis and keeps counts in the sections, not a summary row', async () => {
        await seed({
            exposure: { email: ['a.com', 'b.com'], card: ['c.com'] },
            siteCache: {
                'a.com': site('a.com'),
                'b.com': site('b.com'),
                'c.com': site('c.com'),
            },
        })
        renderPage()

        expect(await screen.findByText('Based on 3 sites analyzed on this device.')).toBeInTheDocument()

        // The four-metric tile row is gone. Each count sits where it belongs.
        expect(screen.queryByRole('region', { name: 'Footprint summary' })).not.toBeInTheDocument()
        expect(screen.queryByText('Sites that received data')).not.toBeInTheDocument()
        expect(screen.queryByText('Data types handed over')).not.toBeInTheDocument()
        expect(screen.queryByText('Sites to review')).not.toBeInTheDocument()

        const region = screen.getByRole('region', { name: 'Sites where you typed data' })
        expect(within(region).getByText('3 sites')).toBeInTheDocument()
        expect(within(region).getByRole('radio', { name: /All sites \(3\)/ })).toBeInTheDocument()
    })

    it('shows each site with its data types, reasons, safety band, last seen date, and allow control', async () => {
        await seed({
            exposure: {
                email: ['flagged.com'],
                password: ['flagged.com', 'safe.com'],
            },
            siteCache: {
                'flagged.com': site('flagged.com', { visitCount: 1, wss: 30 }),
                'safe.com': site('safe.com', { visitCount: 12, wss: 92 }),
            },
            piiEvents: [{
                timestamp: Date.now(),
                site: 'flagged.com',
                fieldType: 'email',
                sensitivity: 'MEDIUM',
                siteWSS: 30,
                scoreImpact: -2,
            }],
        })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Sites where you typed data' })
        expect(within(region).getByRole('button', { name: 'View details: flagged.com' })).toBeInTheDocument()
        expect(within(region).getByRole('button', { name: 'View details: safe.com' })).toBeInTheDocument()

        // Data types and review reasons are plain text in the row body.
        expect(within(region).getByText('email')).toBeInTheDocument()
        expect(within(region).getAllByText('password')).toHaveLength(2)
        expect(within(region).getByText(/Visited once/)).toBeInTheDocument()
        expect(within(region).getByText(/Entered while the site scored low/)).toBeInTheDocument()

        // The badge shows the band word only; the score is in the tooltip.
        expect(within(region).getByText('Poor')).toHaveAttribute('title', 'Safety score: 30/100')
        expect(within(region).getByText('Excellent')).toHaveAttribute('title', 'Safety score: 92/100')

        // Each row footer carries the last seen date and the allow control.
        expect(within(region).getAllByText(/^Last entry /)).toHaveLength(2)
        expect(within(region).getByRole('button', { name: 'Allow: flagged.com' })).toBeInTheDocument()
        expect(within(region).getByRole('button', { name: 'Allow: safe.com' })).toBeInTheDocument()

        fireEvent.click(within(region).getByRole('button', { name: 'View details: flagged.com' }))
        expect(await screen.findByRole('dialog', { name: 'flagged.com' })).toBeInTheDocument()
    })

    it('labels a low current score as a current problem, not an entry-time one', async () => {
        await seed({
            exposure: { email: ['dropped.example'] },
            siteCache: { 'dropped.example': site('dropped.example', { visitCount: 5, wss: 30 }) },
            piiEvents: [{
                timestamp: Date.now(),
                site: 'dropped.example',
                fieldType: 'email',
                sensitivity: 'MEDIUM',
                siteWSS: 90,
                scoreImpact: -1,
            }],
        })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Sites where you typed data' })
        expect(within(region).getByText(/Site now scores low/)).toBeInTheDocument()
        expect(within(region).queryByText(/Entered while the site scored low/)).not.toBeInTheDocument()
    })

    it('shows a retry card when settings cannot be read, then recovers on Try again', async () => {
        await seed({
            exposure: { email: ['once.com'] },
            siteCache: { 'once.com': site('once.com') },
        })
        const getSettingsSpy = vi.spyOn(storage, 'getSettings')
            .mockRejectedValueOnce(new Error('settings read failed'))
        try {
            renderPage()
            const alert = await screen.findByRole('alert')
            expect(alert).toHaveTextContent('Could not load your footprint')
            expect(screen.queryByRole('region', { name: 'Sites where you typed data' })).not.toBeInTheDocument()

            fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))

            const region = await screen.findByRole('region', { name: 'Sites where you typed data' })
            expect(await within(region).findByRole('button', { name: 'View details: once.com' })).toBeInTheDocument()
            expect(getSettingsSpy).toHaveBeenCalledTimes(2)
        } finally {
            getSettingsSpy.mockRestore()
        }
    })

    it('says when a site has not been analyzed yet', async () => {
        await seed({ exposure: { email: ['unknown.com'] } })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Sites where you typed data' })
        expect(within(region).getByRole('button', { name: 'View details: unknown.com' })).toBeInTheDocument()
        expect(within(region).getByText('Not analyzed')).toBeInTheDocument()
        expect(within(region).queryByText('Poor')).not.toBeInTheDocument()
    })

    it('previews six site rows and reveals the rest on demand', async () => {
        const exposure: Record<string, string[]> = { email: [] }
        const siteCache: Record<string, unknown> = {}
        for (let index = 1; index <= 12; index++) {
            const domain = `site${String(index).padStart(2, '0')}.example`
            exposure.email.push(domain)
            siteCache[domain] = site(domain)
        }
        await seed({ exposure, siteCache })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Sites where you typed data' })
        expect(within(region).getByText('12 sites')).toBeInTheDocument()
        expect(within(region).getByRole('button', { name: 'View details: site01.example' })).toBeInTheDocument()
        expect(within(region).getByRole('button', { name: 'View details: site06.example' })).toBeInTheDocument()
        expect(within(region).queryByRole('button', { name: 'View details: site07.example' })).not.toBeInTheDocument()

        fireEvent.click(within(region).getByRole('button', { name: 'Show all 12 sites' }))

        expect(within(region).getByRole('button', { name: 'View details: site12.example' })).toBeInTheDocument()
        fireEvent.click(within(region).getByRole('button', { name: 'Show fewer' }))

        expect(within(region).queryByRole('button', { name: 'View details: site07.example' })).not.toBeInTheDocument()
    })
})

describe('site filters', () => {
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

        const region = await screen.findByRole('region', { name: 'Sites where you typed data' })
        expect(within(region).getByRole('button', { name: 'View details: flagged.com' })).toBeInTheDocument()
        expect(within(region).getByRole('button', { name: 'View details: safe.com' })).toBeInTheDocument()

        fireEvent.click(within(region).getByRole('radio', { name: /Needs review/ }))

        await waitFor(() => {
            expect(within(region).queryByRole('button', { name: 'View details: safe.com' })).not.toBeInTheDocument()
        })
        expect(within(region).getByRole('button', { name: 'View details: flagged.com' })).toBeInTheDocument()
        expect(within(region).getByText('1 of 2 sites')).toBeInTheDocument()

        fireEvent.change(within(region).getByRole('textbox', { name: 'Search domains' }), {
            target: { value: 'nothing' },
        })
        expect(await within(region).findByText('No matching sites')).toBeInTheDocument()
        expect(within(region).getByText('0 of 2 sites')).toBeInTheDocument()

        fireEvent.click(within(region).getByRole('button', { name: 'Clear filters' }))
        expect(within(region).getByRole('textbox', { name: 'Search domains' })).toHaveValue('')
        expect(await within(region).findByRole('button', { name: 'View details: safe.com' })).toBeInTheDocument()
        expect(within(region).getByRole('radio', { name: /All sites \(2\)/ })).toHaveAttribute('aria-checked', 'true')
    })

    it('keeps the review filter in the site section and drops the old summary cards', async () => {
        await seed({
            exposure: { email: ['flagged.com'], password: ['flagged.com', 'safe.com'] },
            siteCache: {
                'flagged.com': site('flagged.com', { visitCount: 1, wss: 30 }),
                'safe.com': site('safe.com', { visitCount: 12, wss: 92 }),
            },
        })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Sites where you typed data' })
        expect(within(region).getByRole('radio', { name: /Needs review/ })).toBeInTheDocument()
        expect(screen.queryByRole('region', { name: 'Review status' })).not.toBeInTheDocument()
        expect(screen.queryByRole('region', { name: 'What you handed over' })).not.toBeInTheDocument()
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

describe('tracker companies', () => {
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
        // The row states coverage across the analyzed sites, and the link name
        // carries the company, categories, and coverage for screen readers.
        expect(within(region).getByText('2 of 2 sites')).toBeInTheDocument()
        const companyLink = within(region).getByRole('link', {
            name: 'View company: Google, Advertising, 2 of 2 sites',
        })
        expect(companyLink).toHaveAttribute('href', '/company/Google')

        fireEvent.click(companyLink)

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

    it('fills the Data held column when the footprint and the cache differ by www, and says when a site holds nothing', async () => {
        await seed({
            exposure: { email: ['www.a.com'] },
            siteCache: {
                'a.com': trackedSite('a.com', 'Google LLC'),
                'b.com': trackedSite('b.com', 'Google LLC'),
            },
        })
        renderPage()

        const companies = await screen.findByRole('region', { name: 'Tracker companies on your sites' })
        fireEvent.click(within(companies).getByRole('link', { name: /^View company: Google,/ }))

        const sites = await screen.findByRole('region', { name: 'Sites it was seen on' })
        const rowFor = (domain: string) => within(sites).getAllByRole('row')
            .find(candidate => within(candidate).queryByRole('button', { name: `View details: ${domain}` }))!

        const filled = within(rowFor('a.com')).getAllByRole('cell')
        expect(within(filled[2]).getByText('email')).toBeInTheDocument()

        const empty = within(rowFor('b.com')).getAllByRole('cell')
        expect(within(empty[2]).getByText('No personal data entered')).toBeInTheDocument()
    })

    it('previews eight tracker companies and reveals the rest on demand', async () => {
        const organizations = [
            'Alpha Trackers',
            'Beta Trackers',
            'Gamma Trackers',
            'Delta Trackers',
            'Epsilon Trackers',
            'Zeta Trackers',
            'Eta Trackers',
            'Theta Trackers',
            'Iota Trackers',
            'Kappa Trackers',
        ]
        const siteCache: Record<string, unknown> = {}
        organizations.forEach((organization, index) => {
            const domain = `site${String(index + 1).padStart(2, '0')}.example`
            siteCache[domain] = trackedSite(domain, organization)
        })
        await seed({ exposure: { email: ['site01.example'] }, siteCache })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Tracker companies on your sites' })
        expect(within(region).getAllByRole('link')).toHaveLength(8)

        fireEvent.click(within(region).getByRole('button', { name: 'Show all 10 companies' }))
        expect(within(region).getAllByRole('link')).toHaveLength(10)

        fireEvent.click(within(region).getByRole('button', { name: 'Show fewer' }))
        expect(within(region).getAllByRole('link')).toHaveLength(8)
    })

    it('says when no tracker company was recorded', async () => {
        await seed({
            exposure: { email: ['a.com'] },
            siteCache: { 'a.com': site('a.com') },
        })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Tracker companies on your sites' })
        expect(within(region).getByText('No tracker companies yet')).toBeInTheDocument()
    })
})

describe('accessibility on Your Footprint', () => {
    it('has no serious axe violations with site rows and tracker rows', async () => {
        await seed({
            exposure: { email: ['once.com'], password: ['safe.com'] },
            siteCache: {
                'once.com': trackedSite('once.com', 'Google LLC'),
                'safe.com': site('safe.com', { visitCount: 1, wss: 30 }),
            },
        })
        const { container } = renderPage()
        await screen.findByRole('region', { name: 'Tracker companies on your sites' })
        await screen.findByText('Based on 2 sites analyzed on this device.')

        const results = await axe.run(container, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
            rules: {
                // jsdom has no layout, so axe cannot measure colors or overlap.
                'color-contrast': { enabled: false },
            },
        })
        const serious = results.violations
            .filter(violation => violation.impact === 'serious' || violation.impact === 'critical')
            .map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`)
        expect(serious).toEqual([])
    })
})

describe('allow control on Your Footprint', () => {
    it('allows a site from its row, and a second click takes it back', async () => {
        await seed({
            exposure: { email: ['once.com'] },
            siteCache: { 'once.com': site('once.com', { visitCount: 1 }) },
        })
        renderPage()

        const help = await screen.findByText('Allowing a site exempts it from the handover penalty. Nothing is deleted.')
        expect(help).toHaveAttribute('id', 'allow-help')
        const allow = await screen.findByRole('button', { name: 'Allow: once.com' })
        expect(allow).toHaveAttribute('aria-pressed', 'false')
        expect(allow).toHaveAttribute('aria-describedby', 'allow-help')
        // The visible label stays at every width, so the state never hides
        // behind an icon alone.
        expect(allow.textContent).toContain('Allow')
        // The control waits for the stored allow list before it accepts a click.
        await waitFor(() => expect(allow).toBeEnabled())
        fireEvent.click(allow)

        await waitFor(async () => expect(await storedWhitelist()).toContain('once.com'))

        // The row follows the stored list, so the label flips without a reload.
        const allowed = await screen.findByRole('button', { name: 'Remove from allow list: once.com' })
        expect(allowed).toHaveAttribute('aria-pressed', 'true')
        expect(allowed.textContent).toContain('Allowed')

        fireEvent.click(allowed)
        await waitFor(async () => expect(await storedWhitelist()).not.toContain('once.com'))
        expect(await screen.findByRole('button', { name: 'Allow: once.com' })).toHaveAttribute('aria-pressed', 'false')
    })

    it('keeps the row and its data in place when the allow control is used', async () => {
        // The row is a record, not a control. Allowing a site must not remove
        // it, hide its data types, or open the details panel.
        await seed({
            exposure: { email: ['once.com'], password: ['once.com'] },
            siteCache: { 'once.com': site('once.com', { visitCount: 1 }) },
        })
        renderPage()

        const allow = await screen.findByRole('button', { name: 'Allow: once.com' })
        await waitFor(() => expect(allow).toBeEnabled())
        fireEvent.click(allow)

        await waitFor(async () => expect(await storedWhitelist()).toContain('once.com'))

        const region = screen.getByRole('region', { name: 'Sites where you typed data' })
        expect(within(region).getByRole('button', { name: 'View details: once.com' })).toBeInTheDocument()
        expect(within(region).getByText('email')).toBeInTheDocument()
        expect(within(region).getByText('password')).toBeInTheDocument()
        // The success toast also has role dialog, so look for the site sheet by
        // its title instead of any dialog.
        expect(screen.queryByRole('dialog', { name: 'once.com' })).not.toBeInTheDocument()
    })

    it('removes every entry that vouches for the site, not only the bare host', async () => {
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

    it('keeps both sites when two rows are allowed before the first save finishes', async () => {
        await seed({
            exposure: { email: ['first.example', 'second.example'] },
            siteCache: {
                'first.example': site('first.example'),
                'second.example': site('second.example'),
            },
        })
        type MockSet = {
            getMockImplementation: () => ((items: Record<string, unknown>) => Promise<void>) | undefined
            mockImplementation: (fn: (items: Record<string, unknown>) => Promise<void>) => unknown
        }
        const setMock = chrome.storage.local.set as unknown as MockSet
        const originalSet = setMock.getMockImplementation()
        if (!originalSet) throw new Error('storage set mock is missing')
        let releaseFirstSave: (() => void) | undefined
        const gate = new Promise<void>((resolve) => { releaseFirstSave = resolve })
        let gated = false
        setMock.mockImplementation((items) => {
            if (!gated && 'settings' in items) {
                gated = true
                return gate.then(() => originalSet(items))
            }
            return originalSet(items)
        })
        try {
            renderPage()
            const first = await screen.findByRole('button', { name: 'Allow: first.example' })
            const second = await screen.findByRole('button', { name: 'Allow: second.example' })
            await waitFor(() => expect(first).toBeEnabled())
            await waitFor(() => expect(second).toBeEnabled())

            fireEvent.click(first)
            fireEvent.click(second)
            releaseFirstSave?.()

            await waitFor(async () => {
                expect((await storedWhitelist()).sort()).toEqual(['first.example', 'second.example'])
            })
        } finally {
            releaseFirstSave?.()
            setMock.mockImplementation(originalSet)
        }
    })
})

describe('T118 footprint accuracy and safe review actions', () => {
    it('merges www and bare domains in buildSiteSummaries', () => {
        const report = buildExposureReport({
            exposure: {
                email: ['www.dup.example'],
                password: ['dup.example'],
            },
            siteCache: {
                'dup.example': site('dup.example', { wss: 45 }) as never,
            },
            now: Date.now(),
        })

        const summaries = buildSiteSummaries(report)
        expect(summaries).toHaveLength(1)
        expect(summaries[0].domain).toBe('dup.example')
        expect(summaries[0].fieldTypes.sort()).toEqual(['email', 'password'])
    })

    it('shows the weekly digest when only digest activity exists', async () => {
        await seed({
            exposure: {},
            siteCache: {
                'risky.example': site('risky.example', { wss: 35 }),
            },
        })
        renderPage()

        const digest = await screen.findByRole('region', { name: 'Weekly digest' })
        expect(within(digest).getByRole('button', { name: 'View details: risky.example' })).toBeInTheDocument()
    })

    it('marks a site reviewed and flags a site through the row action menu without whitelisting it', async () => {
        await seed({
            exposure: { email: ['flagged.example'] },
            siteCache: { 'flagged.example': site('flagged.example', { visitCount: 1, wss: 30 }) },
        })
        renderPage()

        const region = await screen.findByRole('region', { name: 'Sites where you typed data' })
        expect(within(region).getByText('Last entry older than last 100 entries')).toBeInTheDocument()
        expect(within(region).getByRole('radio', { name: 'Needs review (1)' })).toBeInTheDocument()

        const more = within(region).getByRole('button', { name: 'More actions: flagged.example' })
        fireEvent.pointerDown(more)
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark reviewed' }))

        await waitFor(async () => {
            const { settings } = await chrome.storage.local.get('settings')
            expect((settings as { reviewedDomains?: string[] }).reviewedDomains).toContain('flagged.example')
            expect((settings as { whitelist?: string[] }).whitelist ?? []).not.toContain('flagged.example')
        })
        expect(within(region).getByText('Reviewed')).toBeInTheDocument()
        expect(within(region).getByRole('radio', { name: 'Needs review (0)' })).toBeInTheDocument()

        fireEvent.pointerDown(within(region).getByRole('button', { name: 'More actions: flagged.example' }))
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Flag site' }))

        await waitFor(async () => {
            const { settings } = await chrome.storage.local.get('settings')
            expect((settings as { blacklist?: string[] }).blacklist).toContain('flagged.example')
        })
        expect(within(region).getByText('Flagged')).toBeInTheDocument()
    })
})

