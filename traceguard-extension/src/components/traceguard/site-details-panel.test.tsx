import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import '@/lib/i18n'
import type { SiteRiskData } from '@/lib/types'
import { SiteDetailsPanel } from './site-details-panel'

vi.mock('@/lib/ai/policy-report-cache', () => ({
    readCachedPolicyReport: vi.fn(async () => null),
}))

function renderPanel(overrides: Partial<React.ComponentProps<typeof SiteDetailsPanel>> = {}) {
    return render(
        <SiteDetailsPanel
            open
            onOpenChange={() => {}}
            domain="example.com"
            timestamp={1_700_000_000_000}
            wss={55}
            safetyLevel="fair"
            siteData={null}
            {...overrides}
        />,
    )
}

const cachedSite: SiteRiskData = {
    domain: 'cached.com',
    wss: 72,
    breakdown: { reputation: 100, tracking: 100, cookies: 80, input: 40, policy: 70 },
    lastAnalyzed: 1_700_000_000_000,
    visitCount: 1,
    detectionDetails: {
        tracking: { count: 0, known: 0, suspicious: 0 },
        cookies: { total: 1, tracking: 0, thirdParty: 0 },
        input: { total: 2, sensitive: 1, types: ['email'] },
        reputation: { checks: ['Local blocklist'], status: 'Clean' },
        policy: {
            source: 'tosdr',
            grade: 'B',
            serviceId: 123,
            points: [{ title: 'Test policy point', classification: 'good' }],
            documents: [],
        },
    },
}

describe('SiteDetailsPanel', () => {
    it('renders cached inputs, reputation, and policy when opened without a journal row', async () => {
        renderPanel({
            domain: 'cached.com',
            wss: 72,
            safetyLevel: 'good',
            siteData: cachedSite,
        })

        await screen.findByRole('dialog', { name: 'cached.com' })

        expect(screen.getByText('email address')).toBeInTheDocument()
        expect(screen.getByText('clean reputation')).toBeInTheDocument()
        expect(screen.getByText('B')).toBeInTheDocument()
        expect(screen.getByText('Test policy point')).toBeInTheDocument()
        expect(screen.queryByText('Tracker results were not stored for this analysis.')).not.toBeInTheDocument()
        expect(screen.queryByText('Form-field results were not stored for this analysis.')).not.toBeInTheDocument()
        expect(screen.queryByText('Reputation results were not stored for this analysis.')).not.toBeInTheDocument()
        expect(screen.queryByText('Privacy-policy results were not stored for this analysis.')).not.toBeInTheDocument()
    })

    it('does not invent a score, status, or clean sections when no analysis exists', async () => {
        renderPanel({
            wss: null,
            safetyLevel: null,
            timestamp: null,
            siteData: null,
        })

        await screen.findByRole('dialog', { name: 'example.com' })

        expect(screen.getByText('No analysis is stored for this site')).toBeInTheDocument()
        expect(screen.getByText('Not analyzed yet')).toBeInTheDocument()
        expect(screen.queryByTestId('site-details-score')).not.toBeInTheDocument()
        expect(screen.queryByText('Recent visit')).not.toBeInTheDocument()
        expect(screen.queryByText('Critical')).not.toBeInTheDocument()
        expect(screen.queryByText('No trackers were detected on this page.')).not.toBeInTheDocument()
        expect(screen.queryByText('No cookies detected on this page.')).not.toBeInTheDocument()
        expect(screen.queryByText('No personal data fields detected on this page.')).not.toBeInTheDocument()
        expect(screen.queryByText('clean reputation')).not.toBeInTheDocument()
    })

    it('says when a section result was not stored instead of calling an empty record clean', async () => {
        renderPanel({
            domain: 'sparse.com',
            wss: 55,
            safetyLevel: 'fair',
            siteData: {
                domain: 'sparse.com',
                wss: 55,
                breakdown: { reputation: 50, tracking: 50, cookies: 50, input: 50, policy: 50 },
                lastAnalyzed: 1_700_000_000_000,
            },
        })

        await screen.findByRole('dialog', { name: 'sparse.com' })

        expect(screen.getByText('Tracker results were not stored for this analysis.')).toBeInTheDocument()
        expect(screen.getByText('Cookie results were not stored for this analysis.')).toBeInTheDocument()
        expect(screen.getByText('Network results were not stored for this analysis.')).toBeInTheDocument()
        expect(screen.getByText('Form-field results were not stored for this analysis.')).toBeInTheDocument()
        expect(screen.getByText('Fingerprinting results were not stored for this analysis.')).toBeInTheDocument()
        expect(screen.getByText('Reputation results were not stored for this analysis.')).toBeInTheDocument()
        expect(screen.getByText('Privacy-policy results were not stored for this analysis.')).toBeInTheDocument()

        expect(screen.queryByText('No trackers were detected on this page.')).not.toBeInTheDocument()
        expect(screen.queryByText('No cookies detected on this page.')).not.toBeInTheDocument()
        expect(screen.queryByText('No personal data fields detected on this page.')).not.toBeInTheDocument()
        expect(screen.queryByText('clean reputation')).not.toBeInTheDocument()
    })

    it('does not call an unknown reputation status flagged or clean', async () => {
        renderPanel({
            domain: 'unknown.com',
            wss: 55,
            safetyLevel: 'fair',
            siteData: null,
            legacyDetails: {
                reputation: { details: { checks: [], status: 'Unknown' } },
            },
        })

        await screen.findByRole('dialog', { name: 'unknown.com' })

        expect(screen.getByText('Reputation was not determined for this site.')).toBeInTheDocument()
        expect(screen.queryByText('clean reputation')).not.toBeInTheDocument()
        expect(screen.queryByText('suspicious or unsafe')).not.toBeInTheDocument()
    })

    it('renders canonical input labels, detector breakdown score badges, and provisional policy notice', async () => {
        const policyMod = await import('@/lib/ai/policy-report-cache')
        vi.mocked(policyMod.readCachedPolicyReport).mockResolvedValueOnce({
            domain: 'inputs.example',
            grade: 'C',
            score: 55,
            model: 'qwen3.5:9b',
            generatedAt: 1_700_000_000_000,
            policyUrl: 'https://inputs.example/privacy',
            points: [{ title: 'Tracks users across sites', classification: 'bad', caseId: 1, quote: 'We share data.' }],
        } as never)

        renderPanel({
            domain: 'inputs.example',
            wss: 62,
            safetyLevel: 'good',
            siteData: {
                domain: 'inputs.example',
                wss: 62,
                breakdown: { reputation: 95, tracking: 60, cookies: 80, input: 45, policy: 50, fingerprinting: 85 },
                lastAnalyzed: 1_700_000_000_000,
                detectionDetails: {
                    tracking: { count: 1, known: 1, suspicious: 0 },
                    cookies: { total: 1, tracking: 0, thirdParty: 0 },
                    input: { total: 3, sensitive: 3, types: ['credit card', 'security code', 'phone'] },
                    reputation: { checks: [], status: 'Clean' },
                    policy: { source: 'none', grade: '', points: [], documents: [] },
                },
            },
        })

        await screen.findByRole('dialog', { name: 'inputs.example' })
        expect(await screen.findByText('This report is provisional and does not change the site score.')).toBeInTheDocument()
        expect(screen.getByText('credit card number')).toBeInTheDocument()
        expect(screen.getByText('security code')).toBeInTheDocument()
        expect(screen.getByText('phone number')).toBeInTheDocument()
        expect(screen.getByText('Score: 95/100')).toBeInTheDocument()
        expect(screen.getByText('Score: 45/100')).toBeInTheDocument()
    })
})

