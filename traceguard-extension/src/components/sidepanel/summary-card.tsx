import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { PendingLabel } from '@/components/ui/pending'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useSettings } from '@/lib/useStorage'
import { logEvent } from '@/lib/diagnostics'
import { summarizeWithOllama, type OllamaSummaryError } from '@/lib/ai/ollama'
import type { SummaryRequest, SummaryResult } from '@/lib/ai/types'

export function SummaryCard({ request, compact = false }: { request: SummaryRequest | null; compact?: boolean }) {
    const { t, i18n } = useTranslation()
    const settings = useSettings()
    const [summary, setSummary] = useState<SummaryResult | null>(null)
    const [busyKey, setBusyKey] = useState('')
    const [error, setError] = useState<{ key: string; message: string } | null>(null)
    const [summaryKey, setSummaryKey] = useState('')
    const currentKey = request ? JSON.stringify(request.facts) : ''
    const activeKeyRef = useRef(currentKey)
    useEffect(() => {
        activeKeyRef.current = currentKey
    }, [currentKey])

    if (!settings?.enableLocalSummaries || !request) return null

    const busy = busyKey === currentKey
    const visibleError = error?.key === currentKey ? error.message : ''

    const generate = async () => {
        const requestKey = currentKey
        setBusyKey(requestKey)
        setError((previous) => previous?.key === requestKey ? null : previous)
        try {
            const result = await summarizeWithOllama(request, settings.localSummaryModel ?? '')
            // The user switched sites while the model was answering. Drop the
            // stale result instead of overwriting the newer site's summary key.
            if (activeKeyRef.current !== requestKey) return
            setSummary(result)
            setSummaryKey(requestKey)
        } catch (caught) {
            const message = (caught as OllamaSummaryError).message || t('The local summary could not be created.')
            if (activeKeyRef.current === requestKey) setError({ key: requestKey, message })
            logEvent('ui', 'warn', 'ai_summary_ui_failed', 'The summary card could not produce a checked summary', {
                subject: request.subject,
                error: message,
            })
        } finally {
            setBusyKey((current) => current === requestKey ? '' : current)
        }
    }

    return (
        <Card>
            <CardHeader className={compact ? 'p-4 pb-2' : undefined}>
                <CardTitle className={compact ? 'text-sm' : undefined}>{t('On-device summary')}</CardTitle>
                <CardDescription className={compact ? 'text-xs' : undefined}>
                    {t('Ollama on this device checks stored findings for invented details. Entries mean typing began, not submission.')}
                </CardDescription>
            </CardHeader>
            <CardContent className={compact ? 'space-y-2 p-4 pt-2' : 'space-y-2'}>
                {summary && summaryKey === currentKey && (
                    <div className="rounded-md bg-muted/40 p-3 text-sm" aria-live="polite">
                        <p>{summary.text}</p>
                        <p className="mt-2 text-xs text-muted-foreground">
                            {t('Model: {{model}} · {{time}}', {
                                model: summary.model,
                                time: new Date(summary.generatedAt).toLocaleTimeString(i18n.language),
                            })}
                        </p>
                    </div>
                )}
                {visibleError && <p role="alert" className="text-sm text-destructive">{visibleError}</p>}
                <Button size={compact ? 'sm' : 'default'} variant="outline" onClick={generate} disabled={busy}>
                    {busy
                        ? <PendingLabel label={t('Creating summary…')} />
                        : summary && summaryKey === currentKey ? t('Refresh summary') : t('Create summary')}
                </Button>
            </CardContent>
        </Card>
    )
}
