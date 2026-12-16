import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { PendingLabel } from '@/components/ui/pending'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useSettings } from '@/lib/useStorage'
import { logEvent } from '@/lib/diagnostics'
import { useStoredSummary } from '@/hooks/use-stored-summary'
import { summaryFactsKey, summaryJobIsStale, type StoredSummary } from '@/lib/ai/summary-store'
import type { SummaryRequest } from '@/lib/ai/types'

interface SummaryJobResponse {
    ok?: boolean
    entry?: StoredSummary
    error?: string
}

export function SummaryCard({ request }: { request: SummaryRequest | null }) {
    const { t, i18n } = useTranslation()
    const settings = useSettings()
    const stored = useStoredSummary(settings?.enableLocalSummaries ? request : null)
    const [result, setResult] = useState<StoredSummary | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const currentKey = request ? summaryFactsKey(request) : ''

    if (!settings?.enableLocalSummaries || !request) return null

    // Prefer the shared store so a job started on another surface appears here.
    // A result is hidden after the facts change; it no longer describes the site.
    const entry = stored && stored.factsKey === currentKey
        ? stored
        : result && result.factsKey === currentKey ? result : null
    const stale = entry ? summaryJobIsStale(entry) : false
    const running = (busy || entry?.status === 'running') && !stale
    const summary = entry?.status === 'done' ? entry : null
    const entryError = entry?.status === 'error'
        ? entry.error || t('The local summary could not be created.')
        : ''
    const errorText = error || entryError

    const generate = async () => {
        setBusy(true)
        setError('')
        try {
            const response = await chrome.runtime.sendMessage({
                type: 'START_SUMMARY',
                request,
                model: settings.localSummaryModel ?? '',
            }) as SummaryJobResponse | undefined
            if (response?.entry) setResult(response.entry)
            if (!response?.ok) {
                throw new Error(response?.error || t('The local summary could not be created.'))
            }
        } catch (caught) {
            const message = caught instanceof Error ? caught.message : t('The local summary could not be created.')
            setError(message)
            logEvent('ui', 'warn', 'ai_summary_ui_failed', 'The summary card could not produce a checked summary', {
                subject: request.subject,
                error: message,
            })
        } finally {
            setBusy(false)
        }
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t('On-device summary')}</CardTitle>
                <CardDescription>
                    {t('Uses stored findings and browsing patterns. Checks for invented details. Runs only through Ollama on this device. Form entries mean typing began, not that data was submitted.')}
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                {summary && (
                    <div className="rounded-md bg-muted/40 p-3 text-sm" aria-live="polite">
                        <p>{summary.text}</p>
                        <p className="mt-2 text-xs text-muted-foreground">
                            {t('Model: {{model}} · {{time}}', {
                                model: summary.model,
                                time: new Date(summary.generatedAt ?? summary.startedAt).toLocaleString(i18n.language, {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: 'numeric',
                                    minute: '2-digit',
                                }),
                            })}
                        </p>
                    </div>
                )}
                {errorText && <p role="alert" className="text-sm text-destructive-text">{errorText}</p>}
                <Button size="sm" variant="outline" onClick={generate} disabled={running}>
                    {running
                        ? <PendingLabel label={t('Creating summary…')} />
                        : summary ? t('Refresh summary') : t('Create summary')}
                </Button>
            </CardContent>
        </Card>
    )
}
