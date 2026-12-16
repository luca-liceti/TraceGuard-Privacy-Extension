import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import '@/lib/i18n'
import { SiteDetails } from './site-details'
import type { SiteRiskData } from '@/lib/types'

const mocks = vi.hoisted(() => ({
    settings: {
        enableLocalPolicyReports: false,
        localSummaryModel: 'qwen3.5:0.8b' as string | undefined,
    },
    detectHardware: vi.fn(async () => ({
        gpu: 'NVIDIA GeForce RTX 4070',
        kind: 'discrete',
        vramGb: 12,
        tier: 'better',
        model: 'gemma4:12b',
        sizeGb: '8.0 GB',
        note: 'Handles all three jobs.',
    })),
    listRunningOllamaModels: vi.fn(async () => ['qwen3.5:9b']),
}));

const cache = vi.hoisted(() => ({ report: null as any }));

type SendMessageMock = {
    mockReset: () => SendMessageMock;
    mockResolvedValue: (value: unknown) => SendMessageMock;
    mockImplementation: (fn: (message: any) => Promise<unknown>) => SendMessageMock;
    mock: { calls: [message: any][] };
};
const sendMessage = chrome.runtime.sendMessage as unknown as SendMessageMock;

vi.mock('@/lib/useStorage', () => ({ useSettings: () => mocks.settings }))
vi.mock('@/lib/ai/policy-report-cache', () => ({
    readCachedPolicyReport: vi.fn(async () => cache.report),
    saveCachedPolicyReport: vi.fn(async () => {}),
}))
vi.mock('@/lib/ai/ollama', () => ({ listRunningOllamaModels: mocks.listRunningOllamaModels }))
vi.mock('@/lib/diagnostics', () => ({ logEvent: vi.fn() }))
vi.mock('@/lib/ai/hardware', async () => {
    const actual = await vi.importActual<typeof import('@/lib/ai/hardware')>('@/lib/ai/hardware')
    return {
        ...actual,
        detectHardware: mocks.detectHardware,
    }
})

const siteWithPolicy = {
    domain: 'example.com',
    wss: 42,
    breakdown: { policy: 50 },
    detectionDetails: {
        policy: {
            source: 'tosdr',
            serviceId: 'example',
            grade: 'C',
            points: [
                { title: 'Shares data with third parties', classification: 'bad' },
                { title: 'You can delete your account', classification: 'good' },
            ],
        },
    },
} as unknown as SiteRiskData

const unratedSite = {
    ...siteWithPolicy,
    detectionDetails: {
        policy: {
            source: 'local',
            hasLocalPolicy: true,
            points: [],
            documents: [],
        },
    },
} as unknown as SiteRiskData

function renderWithPolicy(site: SiteRiskData = siteWithPolicy) {
    const utils = render(<SiteDetails currentSite={site} />)
    fireEvent.click(screen.getByText('Privacy Policy'))
    return utils
}

beforeEach(() => {
    cache.report = null
    mocks.settings.enableLocalPolicyReports = false
    mocks.settings.localSummaryModel = 'qwen3.5:9b'
    mocks.detectHardware.mockClear()
    mocks.listRunningOllamaModels.mockReset().mockResolvedValue(['qwen3.5:9b'])
    sendMessage.mockReset().mockResolvedValue({})
})

test('says a restricted page cannot be analyzed', () => {
    render(<SiteDetails currentSite={undefined} restrictedPage="file" />)

    expect(screen.getByText('TraceGuard cannot analyze this page. It only reads http and https pages.')).toBeInTheDocument()
    expect(screen.queryByText('Navigate to a website to see its safety score')).toBeNull()
})

test('keeps the normal empty state on a page TraceGuard can read', () => {
    render(<SiteDetails currentSite={undefined} />)

    expect(screen.getByText('Navigate to a website to see its safety score')).toBeInTheDocument()
})

test('clicking the site URL opens its activity log in the dashboard', () => {
    const dashboardUrl = 'chrome-extension://test-id/src/dashboard/index.html#/overview?viewSite=example.com'

    const view = render(<SiteDetails currentSite={siteWithPolicy} />)
    fireEvent.click(view.getByRole('button', { name: 'View activity log: example.com' }))

    expect(chrome.tabs.create).toHaveBeenLastCalledWith({ url: dashboardUrl })
})

test('keeps the compact, capped policy list', () => {
    const { container } = renderWithPolicy()

    expect(screen.getByText('Shares data with third parties')).toBeInTheDocument()
    expect(container.querySelector('[data-radix-scroll-area-viewport]')).not.toBeNull()
})

test('warns that a small model may produce a weaker policy report', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:0.8b'
    mocks.listRunningOllamaModels.mockResolvedValue(['qwen3.5:0.8b'])

    renderWithPolicy(unratedSite)

    // The recommendation is detected asynchronously, so await it before asserting the rest.
    expect(await screen.findByText(/This device can run gemma4:12b\./)).toBeInTheDocument()
    expect(screen.getByText(/is below the size recommended for a policy report/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open model settings' })).toBeInTheDocument()
})

test('opens the dashboard settings modal on the privacy tab from the model settings button', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:0.8b'
    mocks.listRunningOllamaModels.mockResolvedValue(['qwen3.5:0.8b'])

    renderWithPolicy(unratedSite)

    fireEvent.click(await screen.findByRole('button', { name: 'Open model settings' }))

    expect(chrome.tabs.create).toHaveBeenLastCalledWith({
        url: 'chrome-extension://test-id/src/dashboard/index.html#/overview?openSettings=privacy',
    })
})

test('runs a policy report with a smaller model after the warning', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:0.8b'
    mocks.listRunningOllamaModels.mockResolvedValue(['qwen3.5:0.8b'])

    renderWithPolicy(unratedSite)

    // A warning, not a gate: the user can still get the report.
    await waitFor(() => expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: 'START_POLICY_REPORT',
        model: 'qwen3.5:0.8b',
    })))
    expect(screen.getByText(/is below the size recommended for a policy report/)).toBeInTheDocument()
})

test('keeps the OLLAMA_ORIGINS setup detail behind Help', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:9b'
    sendMessage.mockResolvedValue({
        ok: false,
        error: 'Ollama refused this extension with HTTP 403. Add chrome-extension://* to OLLAMA_ORIGINS and restart Ollama.',
    })

    renderWithPolicy(unratedSite)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Ollama refused this extension. Allow the extension in OLLAMA_ORIGINS, then try again.')
    // A paragraph cannot contain <details>, so this also guards the HTML nesting.
    expect(alert.tagName).not.toBe('P')
    expect(alert.querySelector('details')).not.toBeNull()
    const help = screen.getByText('Help')
    expect(help.tagName).toBe('SUMMARY')
    expect(help.closest('details')).toHaveTextContent('Add chrome-extension://* to OLLAMA_ORIGINS')
})

test('does not open a policy page when no model is selected', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = undefined

    renderWithPolicy(unratedSite)

    await waitFor(() => expect(chrome.runtime.sendMessage).not.toHaveBeenCalled())
})

test('does not open a policy page when the selected capable model is not loaded', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:9b'
    mocks.listRunningOllamaModels.mockResolvedValue([])

    renderWithPolicy(unratedSite)

    expect(await screen.findByRole('alert')).toHaveTextContent('The selected local model is not loaded in Ollama.')
    expect(mocks.listRunningOllamaModels).toHaveBeenCalledTimes(1)
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled()
})

test('starts the local report without waiting for a click', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:9b'
    sendMessage.mockResolvedValue({ ok: false, reason: 'unreadable' })

    renderWithPolicy(unratedSite)

    expect(screen.queryByText(/is below the size recommended for a policy report/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Analyze policy/ })).not.toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent('The policy page could not be read. It may need a login or interaction, or it may be a PDF. Try again')
    expect(mocks.listRunningOllamaModels).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
})

test('does not show a ToS;DR report link when there is no actual rating', () => {
    renderWithPolicy(unratedSite)

    expect(screen.queryByText('View full report')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /ToS;DR/ })).not.toBeInTheDocument()
})

test('keeps a real ToS;DR report link for a rated service', () => {
    renderWithPolicy(siteWithPolicy)

    expect(screen.getByText('View full report')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /ToS;DR/ })).toBeInTheDocument()
})

test('does not show loading on a rated site while another site report is running', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:9b'
    let resolveCapture!: (value: unknown) => void
    sendMessage.mockImplementation(() => new Promise((resolve) => {
        resolveCapture = resolve
    }) as Promise<any>)
    const first = { ...unratedSite, domain: 'unrated.example' }
    const view = render(<SiteDetails currentSite={first} />)
    fireEvent.click(screen.getByText('Privacy Policy'))
    expect(await screen.findByRole('status')).toBeInTheDocument()

    view.rerender(<SiteDetails currentSite={siteWithPolicy} />)
    fireEvent.click(screen.getByText('Privacy Policy'))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText('C')).toBeInTheDocument()

    resolveCapture({ ok: false, reason: 'unreadable' })
    await waitFor(() => expect(chrome.runtime.sendMessage).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('starts the policy job in the worker and shows its report', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:9b'
    const report = {
        status: 'provisional',
        score: 16,
        grade: 'E',
        evidence: ['We may sell your personal information.'],
        points: [{
            caseId: 'data-sold',
            title: 'Your personal data is sold',
            topic: 'Data sharing',
            classification: 'blocker',
            quote: 'We may sell your personal information.',
        }],
        model: 'qwen3.5:9b',
        promptVersion: 'policy-report-v5',
        policyUrl: 'https://example.com/privacy',
        contentHash: 'd'.repeat(64),
        sentencesRead: 12,
        sentencesTotal: 14,
        generatedAt: 1000,
    }
    sendMessage.mockImplementation((message: any) => {
        if (message?.type === 'START_POLICY_REPORT') {
            return Promise.resolve({ ok: true, report })
        }
        return Promise.resolve({})
    })

    renderWithPolicy(unratedSite)

    expect(await screen.findByText('Your personal data is sold')).toBeInTheDocument()
    expect(screen.getByText('Policy report grade')).toBeInTheDocument()
    expect(screen.getByText('This report does not change the site score.')).toBeInTheDocument()
    // The policy detector is unrated, so its header keeps the dash. The report
    // grade must not replace it; the report block carries its own letter.
    const policyHeader = screen.getByRole('button', { name: /Privacy Policy/ })
    expect(policyHeader).toHaveTextContent('—')
    expect(policyHeader).not.toHaveTextContent('E')
    expect(screen.getByText('16/100 · E')).toBeInTheDocument()
    expect(screen.getByText(/Read 12 of 14 numbered sentences/)).toBeInTheDocument()
    expect(screen.getByText(/qwen3\.5:9b/)).toBeInTheDocument()
    expect(screen.getByText(/policy-report-v5/)).toBeInTheDocument()
    expect(screen.getByText('https://example.com/privacy')).toBeInTheDocument()
    const details = document.querySelector('details')
    expect(details).not.toBeNull()
    expect(details?.querySelector('summary')).toHaveTextContent('Your personal data is sold')
    expect(details?.querySelector('blockquote')).toHaveTextContent('We may sell your personal information.')
    expect(details?.querySelector('a')).toHaveAttribute('href', 'https://example.com/privacy')
    expect(document.querySelector('[title="We may sell your personal information."]')).toBeNull()
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: 'START_POLICY_REPORT',
        domain: 'example.com',
        model: 'qwen3.5:9b',
        documents: [],
    }))
})

test('shows the policy job error', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:9b'
    sendMessage.mockResolvedValue({
        ok: false,
        error: 'The local policy report took too long.',
    })

    renderWithPolicy(unratedSite)

    expect(await screen.findByRole('alert')).toHaveTextContent('The local policy report took too long.')
})

test('shows the capture reason when the policy cannot be found', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:9b'
    sendMessage.mockResolvedValue({
        ok: false,
        reason: 'no-candidates',
    })

    renderWithPolicy(unratedSite)

    expect(await screen.findByRole('alert')).toHaveTextContent('No privacy policy link was found on this site. Open the policy page and try again.')
})

test('shows a site that was already analyzed without running the model again', async () => {
    mocks.settings.enableLocalPolicyReports = true
    mocks.settings.localSummaryModel = 'qwen3.5:9b'
    cache.report = {
        status: 'provisional',
        score: 16,
        grade: 'E',
        evidence: ['We may sell your personal information.'],
        points: [{
            caseId: 'data-sold',
            title: 'Your personal data is sold',
            topic: 'Data sharing',
            classification: 'blocker',
            quote: 'We may sell your personal information.',
        }],
        model: 'qwen3.5:4b',
        promptVersion: 'policy-report-v5',
        policyUrl: 'https://example.com/privacy',
        contentHash: 'd'.repeat(64),
        sentencesRead: 12,
        sentencesTotal: 14,
        generatedAt: Date.now(),
    }

    renderWithPolicy(unratedSite)

    expect(await screen.findByText('Your personal data is sold')).toBeInTheDocument()
    expect(screen.getByText(/Generated on this device by qwen3\.5:4b/)).toBeInTheDocument()
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled()
})
