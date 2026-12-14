import { logEvent } from '../diagnostics';
import { summarizeWithOllama } from './ollama';
import { hashPolicyContent, POLICY_REPORT_PROMPT_VERSION, ratePrivacyPolicyLocally, type PolicyReportResult } from './policy-report';
import { findCachedPolicyReportByContent, saveCachedPolicyReport } from './policy-report-cache';
import { preparePrivacyPolicyText } from './policy-text';
import {
    saveStoredSummary,
    summaryFactsKey,
    summaryStoreKey,
    type StoredSummary,
} from './summary-store';
import type { SummaryRequest } from './types';

const runningSummaries = new Map<string, Promise<StoredSummary>>();
const runningPolicies = new Map<string, Promise<PolicyReportResult>>();

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function clearWhenDone<T>(jobs: Map<string, Promise<T>>, key: string, job: Promise<T>): void {
    const cleanup = () => {
        if (jobs.get(key) === job) jobs.delete(key);
    };
    void job.then(cleanup, cleanup);
}

/**
 * Run one summary and store each state. This executes in the offscreen
 * document, not in the popup or side panel, so closing either cannot cancel it.
 */
export function startSummaryJob(request: SummaryRequest, model: string): Promise<StoredSummary> {
    const key = summaryStoreKey(request);
    const existing = runningSummaries.get(key);
    if (existing) return existing;

    const job = runSummaryJob(key, request, model);
    runningSummaries.set(key, job);
    clearWhenDone(runningSummaries, key, job);
    return job;
}

async function runSummaryJob(key: string, request: SummaryRequest, model: string): Promise<StoredSummary> {
    const base = {
        factsKey: summaryFactsKey(request),
        subject: request.subject,
        subjectName: request.subjectName,
        model,
        startedAt: Date.now(),
    };
    await saveStoredSummary(key, { ...base, status: 'running' });

    try {
        const result = await summarizeWithOllama(request, model);
        const done: StoredSummary = {
            ...base,
            status: 'done',
            text: result.text,
            model: result.model,
            generatedAt: result.generatedAt,
        };
        await saveStoredSummary(key, done);
        logEvent('background', 'info', 'ai_summary_job_finished', 'A local summary finished', {
            subject: request.subject,
            model: result.model,
        });
        return done;
    } catch (error) {
        const failed: StoredSummary = { ...base, status: 'error', error: errorMessage(error) };
        await saveStoredSummary(key, failed);
        logEvent('background', 'warn', 'ai_summary_job_failed', 'A local summary job failed', {
            subject: request.subject,
            error: failed.error,
        });
        return failed;
    }
}

/** Run one policy report and write the existing cache. */
export function startPolicyReportJob(input: {
    domain: string;
    page: { url: string; title: string; text: string };
    model: string;
}): Promise<PolicyReportResult> {
    const existing = runningPolicies.get(input.domain);
    if (existing) return existing;

    const job = runPolicyReportJob(input);
    runningPolicies.set(input.domain, job);
    clearWhenDone(runningPolicies, input.domain, job);
    return job;
}

async function runPolicyReportJob(input: {
    domain: string;
    page: { url: string; title: string; text: string };
    model: string;
}): Promise<PolicyReportResult> {
    // The page was read before this job started. Hash its text first: if the
    // policy is unchanged since an earlier analysis, no model run is needed.
    const prepared = preparePrivacyPolicyText(input.page);
    if (prepared.ok) {
        const contentHash = await hashPolicyContent(prepared.text);
        const cached = await findCachedPolicyReportByContent(
            contentHash,
            input.model,
            POLICY_REPORT_PROMPT_VERSION,
        );
        if (cached) {
            await saveCachedPolicyReport(input.domain, cached);
            logEvent('background', 'info', 'policy_report_reused', 'An unchanged policy reused its cached report', {
                host: input.domain,
                model: cached.model,
            });
            return cached;
        }
    }

    const report = await ratePrivacyPolicyLocally({ ...input.page, model: input.model });
    await saveCachedPolicyReport(input.domain, report);
    logEvent('background', 'info', 'policy_report_job_finished', 'A local policy report finished', {
        host: input.domain,
        model: report.model,
    });
    return report;
}
