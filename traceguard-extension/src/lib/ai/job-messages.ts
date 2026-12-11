import { z } from 'zod';
import { MAX_FACT_LABEL_CHARS, MAX_FACT_VALUE_CHARS, MAX_FACTS_PER_REQUEST } from './limits';
import { MAX_POLICY_TEXT_CHARS } from './policy-text';

export const summaryRequestSchema = z.object({
    subject: z.enum(['site', 'log']),
    subjectName: z.string().min(1).max(253),
    facts: z.array(z.object({
        label: z.string().min(1).max(MAX_FACT_LABEL_CHARS),
        value: z.string().min(1).max(MAX_FACT_VALUE_CHARS),
    })).min(1).max(MAX_FACTS_PER_REQUEST),
});

/** The only summary input a message may carry into the worker. */
export const startSummaryMessageSchema = z.object({
    type: z.literal('START_SUMMARY'),
    model: z.string().max(100),
    request: summaryRequestSchema,
});

export type StartSummaryMessage = z.infer<typeof startSummaryMessageSchema>;

/** The UI asks for a review of the active site; the worker captures the page. */
export const startPolicyReportMessageSchema = z.object({
    type: z.literal('START_POLICY_REPORT'),
    domain: z.string().min(1).max(253),
    model: z.string().max(100),
    documents: z.array(z.unknown()).max(10),
});

export type StartPolicyReportMessage = z.infer<typeof startPolicyReportMessageSchema>;

export const policyPageSchema = z.object({
    url: z.string().min(1).max(2_048),
    title: z.string().min(1).max(200),
    text: z.string().min(1).max(MAX_POLICY_TEXT_CHARS),
});

export const offscreenSummaryMessageSchema = z.object({
    type: z.literal('OFFSCREEN_SUMMARY'),
    model: z.string().max(100),
    request: summaryRequestSchema,
});

export const offscreenPolicyMessageSchema = z.object({
    type: z.literal('OFFSCREEN_POLICY'),
    domain: z.string().min(1).max(253),
    model: z.string().max(100),
    page: policyPageSchema,
});
