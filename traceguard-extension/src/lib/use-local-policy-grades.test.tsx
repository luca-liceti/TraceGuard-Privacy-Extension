import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { exportKey, generateAesKey } from './crypto'
import { saveCachedPolicyReport } from './ai/policy-report-cache'
import type { PolicyReportResult } from './ai/policy-report'
import { useLocalPolicyGrades } from './useStorage'

const report: PolicyReportResult = {
    status: 'provisional',
    score: 16,
    grade: 'E',
    evidence: [],
    points: [],
    model: 'qwen3.5:4b',
    promptVersion: 'policy-report-v5',
    policyUrl: 'https://example.com/privacy',
    contentHash: 'a'.repeat(64),
    sentencesRead: 12,
    sentencesTotal: 14,
    generatedAt: 1_700_000_000_000,
}

describe('useLocalPolicyGrades', () => {
    beforeEach(async () => {
        await chrome.storage.local.clear()
        const key = await generateAesKey()
        await chrome.storage.session.set({ cryptoKeyHex: await exportKey(key) })
    })

    it('lists the grades this device generated, and picks up a new report', async () => {
        await saveCachedPolicyReport('example.com', report)

        const { result } = renderHook(() => useLocalPolicyGrades())
        await waitFor(() => expect(result.current).toEqual({ 'example.com': 'E' }))

        // The dashboard stays open while a report finishes in the side panel.
        await act(async () => {
            await saveCachedPolicyReport('other.example', {
                ...report,
                grade: 'B',
                contentHash: 'b'.repeat(64),
                policyUrl: 'https://other.example/privacy',
            })
        })

        await waitFor(() =>
            expect(result.current).toEqual({ 'example.com': 'E', 'other.example': 'B' })
        )
    })
})
