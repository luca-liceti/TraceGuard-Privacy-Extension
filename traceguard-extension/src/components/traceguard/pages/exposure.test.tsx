/**
 * =============================================================================
 * FOOTPRINT LEDGER PAGE
 * =============================================================================
 *
 * The page is site-first: one row per site, with every data type it holds and
 * one allow control. These tests pin the things that keep it honest:
 *
 * 1. The allow button writes the same allow list the settings screen edits, so
 *    the two cannot disagree about which sites are trusted.
 * 2. The row shows the state it is in, and a second click takes it back.
 * 3. Removing takes out every entry that vouched for the row. An entry covers
 *    its own subdomains, so `patreon.com` covers `www.patreon.com`, and
 *    dropping the bare host would leave the row still allowed.
 * 4. A site that holds several data types is one row, not one row per type.
 * =============================================================================
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { SiteDetailsProvider } from '@/components/traceguard/site-details-context'
import { buildDeletionIndex, loadDeletionDirectory } from '@/lib/deletion-directory'
import ExposurePage from './exposure'

const deletionEntries = vi.hoisted(() => ({
    entries: [
        {
            name: 'WhatsApp',
            domains: ['whatsapp.com'],
            url: 'https://faq.whatsapp.com/2138577903196467/',
            difficulty: 'medium' as const,
            notes: 'From the app: Settings -> Account -> Delete your account.',
            email: null,
        },
    ],
}))

// The bundled directory is fetched at runtime; tests use a small fixture.
vi.mock('@/lib/deletion-directory', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/deletion-directory')>()
    return {
        ...actual,
        loadDeletionDirectory: vi.fn(),
    }
})

const deletionCapturedAt = Date.UTC(2026, 11, 22, 12)

beforeEach(() => {
    vi.mocked(loadDeletionDirectory).mockResolvedValue({
        index: buildDeletionIndex(deletionEntries.entries),
        capturedAt: deletionCapturedAt,
    })
})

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

function trackedSite(domain: string, organizations: string[]) {
    return site(domain, {
        enrichedDetails: {
            trackers: {
                items: organizations.map(organization => ({ organization })),
                summary: { total: organizations.length, active: 0, blockedByBrowser: 0, byCategory: {} },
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
        <Toaster>
            <SiteDetailsProvider>
                <ExposurePage />
            </SiteDetailsProvider>
        </Toaster>
    )
}

async function storedWhitelist(): Promise<string[]> {
    const { settings } = await chrome.storage.local.get('settings')
    return (settings as { whitelist?: string[] } | undefined)?.whitelist ?? []
}

describe('allow control on Your Footprint', () => {
    it('allows a site from its row, and a second click takes it back', async () => {
        await seed({
            exposure: { email: ['once.com'] },
            siteCache: { 'once.com': site('once.com', { visitCount: 1 }) },
            whitelist: ['other.com'],
        })
        renderPage()

        // The footer explains what allowing does, so the control never reads as
        // deleting data or as a block.
        expect(await screen.findByText('Allowing a site trusts it for safety only. It does not excuse a weak data grade. Nothing is deleted.')).toBeInTheDocument()

        const allow = await screen.findByRole('button', { name: 'Allow: once.com' })
        // The control stays disabled until the stored allow list has loaded.
        await waitFor(() => expect(allow).toBeEnabled())
        expect(allow).toHaveAttribute('aria-pressed', 'false')
        fireEvent.click(allow)

        // Allowing adds the host and leaves unrelated entries alone.
        await waitFor(async () => expect(await storedWhitelist()).toEqual(['other.com', 'once.com']))

        // The row follows the stored list, so the label flips without a reload.
        const allowed = await screen.findByRole('button', { name: 'Remove from allow list: once.com' })
        expect(allowed).toHaveAttribute('aria-pressed', 'true')

        fireEvent.click(allowed)
        await waitFor(async () => expect(await storedWhitelist()).toEqual(['other.com']))
        expect(await screen.findByRole('button', { name: 'Allow: once.com' })).toHaveAttribute('aria-pressed', 'false')
    })

    it('removes every entry that vouches for the row, not only the bare host', async () => {
        await seed({
            exposure: { email: ['www.patreon.com'] },
            siteCache: { 'www.patreon.com': site('www.patreon.com') },
            whitelist: ['patreon.com', 'www.patreon.com', 'other.com'],
        })
        renderPage()

        const allowed = await screen.findByRole('button', { name: 'Remove from allow list: www.patreon.com' })
        fireEvent.click(allowed)

        // Nothing is left behind that would still exempt the row, and an
        // unrelated entry is not touched.
        await waitFor(async () => expect(await storedWhitelist()).toEqual(['other.com']))
    })
})

describe('site-first ledger', () => {
    it('shows one row per site with every data type it holds', async () => {
        await seed({
            exposure: { email: ['once.com'], password: ['once.com'] },
            siteCache: { 'once.com': site('once.com', { visitCount: 1 }) },
        })
        renderPage()

        // One allow control for the site, not one per data type.
        expect(await screen.findAllByRole('button', { name: 'Allow: once.com' })).toHaveLength(1)

        const row = screen.getByText('once.com').closest('tr')!
        expect(within(row).getByText('email')).toBeInTheDocument()
        expect(within(row).getByText('password')).toBeInTheDocument()
        expect(within(row).getByText('Visited once')).toBeInTheDocument()
    })

    it('filters by search and by the might-be-forgotten toggle', async () => {
        await seed({
            exposure: { email: ['once.com', 'bank.com'] },
            siteCache: {
                'once.com': site('once.com', { visitCount: 1 }),
                'bank.com': site('bank.com', { visitCount: 50, wss: 95 }),
            },
        })
        renderPage()

        await screen.findByText('once.com')
        expect(screen.getByText('bank.com')).toBeInTheDocument()

        // Search narrows the table to matching domains.
        const search = screen.getByRole('textbox', { name: 'Search sites' })
        fireEvent.change(search, { target: { value: 'bank' } })
        expect(screen.getByText('bank.com')).toBeInTheDocument()
        expect(screen.queryByText('once.com')).not.toBeInTheDocument()
        fireEvent.change(search, { target: { value: '' } })

        // The toggle keeps only sites with at least one flag.
        const forgotten = screen.getByRole('button', { name: /Show only sites that might be forgotten/ })
        fireEvent.click(forgotten)
        expect(screen.getByText('once.com')).toBeInTheDocument()
        expect(screen.queryByText('bank.com')).not.toBeInTheDocument()
        fireEvent.click(forgotten)

        // With no allowed sites, the allowed filter shows the empty state, and
        // Clear filters brings the table back.
        fireEvent.click(screen.getByRole('button', { name: 'Show only allowed sites' }))
        expect(screen.getByText('No sites match these filters')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
        expect(screen.getByText('once.com')).toBeInTheDocument()
        expect(screen.getByText('bank.com')).toBeInTheDocument()
    })

    it('sorts by score and keeps unscored sites last in both directions', async () => {
        await seed({
            exposure: { email: ['alpha.com', 'beta.com', 'gamma.com'] },
            siteCache: {
                'alpha.com': site('alpha.com', { wss: 90, lastAnalyzed: Date.now() - 30 * DAY, visitCount: 50 }),
                'beta.com': site('beta.com', { wss: 40, lastAnalyzed: Date.now() - 30 * DAY, visitCount: 50 }),
                // gamma.com is not in the cache, so it has no score.
            },
        })
        renderPage()

        await screen.findByText('alpha.com')
        const table = screen.getByRole('table')
        const domainOrder = () => within(table).getAllByRole('row').slice(1).map(row =>
            within(row).getByRole('button', { name: /^View details: / }).textContent
        )

        // Highest score first, unscored last.
        fireEvent.click(screen.getByRole('button', { name: 'Grades' }))
        expect(screen.getByRole('columnheader', { name: 'Grades' })).toHaveAttribute('aria-sort', 'descending')
        expect(domainOrder()).toEqual(['alpha.com', 'beta.com', 'gamma.com'])

        // Lowest score first, unscored still last.
        fireEvent.click(screen.getByRole('button', { name: 'Grades' }))
        expect(screen.getByRole('columnheader', { name: 'Grades' })).toHaveAttribute('aria-sort', 'ascending')
        expect(domainOrder()).toEqual(['beta.com', 'alpha.com', 'gamma.com'])
    })

    it('switches to tracker companies, searches them, and expands the sites', async () => {
        await seed({
            exposure: { email: ['alpha.com'] },
            siteCache: {
                'alpha.com': trackedSite('alpha.com', ['Google LLC', 'Meta']),
                'beta.com': trackedSite('beta.com', ['Google']),
            },
        })
        renderPage()

        await screen.findByText('alpha.com')
        fireEvent.mouseDown(screen.getByRole('tab', { name: /Tracker companies/ }))

        const search = await screen.findByRole('textbox', { name: 'Search tracker companies' })
        const table = screen.getByRole('table')
        expect(within(table).getByText('Google')).toBeInTheDocument()
        expect(within(table).getByText('Meta')).toBeInTheDocument()

        // Search narrows to matching companies.
        fireEvent.change(search, { target: { value: 'meta' } })
        expect(within(table).getByText('Meta')).toBeInTheDocument()
        expect(within(table).queryByText('Google')).not.toBeInTheDocument()
        fireEvent.change(search, { target: { value: '' } })

        // Expanding a company names the sites it was seen on.
        fireEvent.click(screen.getByRole('button', { name: 'Show sites for Google' }))
        expect(screen.getByText('Sites it was seen on')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'View details: alpha.com' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'View details: beta.com' })).toBeInTheDocument()
        expect(document.getElementById('tracker-sites-0')).not.toBeNull()
        expect(screen.getByRole('button', { name: 'Hide sites for Google' })).toHaveAttribute('aria-expanded', 'true')
    })

    it('opens site details from every link in the traffic tab', async () => {
        await seed({
            exposure: { email: ['www.google.com', 'mail.google.com', 'google.com', 'example.com'] },
            siteCache: {
                'www.google.com': site('www.google.com', { visitCount: 4 }),
                'mail.google.com': site('mail.google.com', { visitCount: 2 }),
                'example.com': site('example.com', { visitCount: 1 }),
            },
        })
        renderPage()

        fireEvent.mouseDown(await screen.findByRole('tab', { name: /Traffic/ }))

        // The heading names the busiest site and opens that exact site. The
        // company domain sits in the metadata line, and every other site
        // (including a handover-only site) is a link below it. A single-site
        // company uses its domain as the heading.
        const primarySite = await screen.findByRole('button', { name: 'View details: www.google.com' })
        expect(screen.getAllByText('Handed over: email')).toHaveLength(2)
        expect(screen.getByText(/^google\.com · 3 sites · 6 page loads$/)).toBeInTheDocument()
        expect(primarySite).toHaveTextContent('www.google.com')
        const otherSite = screen.getByRole('button', { name: 'View details: mail.google.com' })
        expect(otherSite).toHaveTextContent('mail.google.com')
        const handoverOnlySite = screen.getByRole('button', { name: 'View details: google.com' })
        expect(handoverOnlySite).toHaveTextContent('google.com')
        const singleSite = screen.getByRole('button', { name: 'View details: example.com' })
        expect(singleSite).toHaveTextContent('example.com')

        const openAndClose = async (button: HTMLElement, domain: string) => {
            fireEvent.click(button)
            expect(await screen.findByRole('heading', { name: domain })).toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: 'Close' }))
            await waitFor(() =>
                expect(screen.queryByRole('heading', { name: domain })).not.toBeInTheDocument()
            )
        }

        await openAndClose(primarySite, 'www.google.com')
        await openAndClose(otherSite, 'mail.google.com')
        await openAndClose(handoverOnlySite, 'google.com')
        await openAndClose(singleSite, 'example.com')
    })

    it('offers a close-account guide for covered sites and a prepared request for the rest', async () => {
        await seed({
            exposure: { email: ['www.whatsapp.com', 'unlisted.example'] },
            siteCache: {
                'www.whatsapp.com': site('www.whatsapp.com'),
                'unlisted.example': site('unlisted.example', {
                    detectionDetails: {
                        policy: {
                            source: 'tosdr',
                            documents: [{ name: 'Privacy Policy', url: 'https://unlisted.example/privacy' }],
                        },
                    },
                }),
            },
        })
        renderPage()

        const close = await screen.findByRole('button', { name: 'Close account: www.whatsapp.com' })
        const unlisted = screen.getByRole('button', { name: 'Close account: unlisted.example' })
        expect(screen.getByRole('columnheader', { name: 'Close account' })).toBeInTheDocument()

        fireEvent.click(close)
        expect(
            await screen.findByRole('heading', { name: 'Close your account on WhatsApp' })
        ).toBeInTheDocument()
        const link = screen.getByRole('link', { name: 'Open deletion page' })
        expect(link).toHaveAttribute('href', 'https://faq.whatsapp.com/2138577903196467/')
        expect(link).toHaveAttribute('rel', 'noopener noreferrer')
        expect(
            screen.getByText('From the app: Settings -> Account -> Delete your account.')
        ).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'JustDeleteMe' })).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Close' }))
        await waitFor(() =>
            expect(screen.queryByRole('heading', { name: 'Close your account on WhatsApp' })).not.toBeInTheDocument()
        )
        await waitFor(() => expect(close).toHaveFocus())

        // A site outside the directory still gets the prepared request and its policy link.
        fireEvent.click(unlisted)
        expect(
            await screen.findByRole('heading', { name: 'Close your account on unlisted.example' })
        ).toBeInTheDocument()
        expect(
            screen.getByText("TraceGuard has no deletion guide for this site. You can still prepare a request and send it to the site's privacy contact.")
        ).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Open privacy policy' })).toHaveAttribute(
            'href',
            'https://unlisted.example/privacy'
        )
        expect(screen.queryByRole('link', { name: 'Open deletion page' })).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Copy request' })).toBeInTheDocument()
    })

    it('shows a retryable notice when the deletion directory fails to load', async () => {
        vi.mocked(loadDeletionDirectory).mockRejectedValueOnce(new Error('offline'))
        await seed({
            exposure: { email: ['once.com'] },
            siteCache: { 'once.com': site('once.com', { visitCount: 1 }) },
        })
        renderPage()

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Account deletion guides could not be loaded. You can still prepare a request from any site row.'
        )
        const close = await screen.findByRole('button', { name: 'Close account: once.com' })
        fireEvent.click(close)
        expect(
            await screen.findByText("The account deletion guide could not be loaded. You can still prepare a request and send it to the site's privacy contact.")
        ).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Copy request' })).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Close' }))
        await waitFor(() =>
            expect(screen.queryByRole('heading', { name: 'Close your account on once.com' })).not.toBeInTheDocument()
        )

        // Retry loads the fixture and removes the notice.
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
        expect(screen.getByRole('button', { name: 'Close account: once.com' })).toBeInTheDocument()
    })
})
