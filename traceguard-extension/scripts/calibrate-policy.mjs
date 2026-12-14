/**
 * Measure the shipped policy report against ToS;DR-graded policy samples.
 *
 * Usage:
 *   node scripts/calibrate-policy.mjs <samples.json> <results.json> [model]
 *
 * Each sample: { "id": "...", "grade": "A"|"B"|"C"|"D"|"E", "text": "...",
 *                "blockers": ["data-sold"] (optional) }
 *
 * The script bundles the real policy-report module, so it sends the same
 * instruction, case list, and sampling options as the extension, and parses
 * the reply with the same parser. It measures exact grade agreement, blocker
 * recall on samples that name expected blockers, and the rate of A or B on
 * samples graded D or E. It measures the selection step only: the second,
 * support-check call is not run, so the numbers do not describe the confirmed
 * report the extension shows. Use it to compare models and prompts.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [inputPath, outputPath, modelArg] = process.argv.slice(2);
if (!inputPath || !outputPath) {
    process.stderr.write('Usage: node scripts/calibrate-policy.mjs <samples.json> <results.json> [model]\n');
    process.exit(2);
}

const model = (modelArg || 'qwen3.5:0.8b').trim();
const samples = JSON.parse(readFileSync(inputPath, 'utf8'));
if (!Array.isArray(samples) || samples.length === 0) throw new Error('Calibration input must be a non-empty array.');

const bundleDir = mkdtempSync(join(tmpdir(), 'traceguard-calibration-'));
const bundlePath = join(bundleDir, 'policy-report.mjs');
execFileSync('npx', [
    'esbuild',
    'src/lib/ai/policy-report.ts',
    '--bundle',
    '--format=esm',
    '--platform=node',
    `--outfile=${bundlePath}`,
    '--log-level=error',
], { stdio: 'inherit' });
const { buildPolicyChatBody, parsePolicyEstimate, numberSentences, POLICY_REPORT_PROMPT_VERSION } =
    await import(`file://${bundlePath}`);

const results = [];
for (const sample of samples) {
    const text = typeof sample?.text === 'string' ? sample.text.trim() : '';
    if (!sample || typeof sample.id !== 'string' || !/^[A-E]$/.test(sample.grade) || text.length < 500) {
        results.push({
            id: sample?.id ?? 'invalid',
            expectedGrade: sample?.grade ?? null,
            usable: false,
            error: 'Each sample needs id, grade A-E, and at least 500 characters of policy text.',
        });
        continue;
    }
    const startedAt = Date.now();
    try {
        const sentences = numberSentences(text);
        const body = buildPolicyChatBody(model, sample.title ?? sample.id, sample.url ?? `https://example.invalid/${sample.id}`, sentences);
        const response = await fetch('http://localhost:11434/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(120_000),
            body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}.`);
        const payload = await response.json();
        const content = payload?.message?.content;
        if (typeof content !== 'string') throw new Error('Ollama returned no policy report text.');
        const estimate = parsePolicyEstimate(content, sentences);
        if (!estimate) throw new Error('No selected case survived parsing.');
        const foundBlockers = new Set(estimate.points.filter(point => point.classification === 'blocker').map(point => point.caseId));
        const expectedBlockers = Array.isArray(sample.blockers)
            ? sample.blockers.filter(id => typeof id === 'string')
            : [];
        results.push({
            id: sample.id,
            expectedGrade: sample.grade,
            score: estimate.score,
            predictedGrade: estimate.grade,
            gradeMatch: estimate.grade === sample.grade,
            expectedBlockers,
            foundBlockers: [...foundBlockers],
            blockerHits: expectedBlockers.filter(id => foundBlockers.has(id)).length,
            caseCount: estimate.points.length,
            usable: true,
            seconds: Math.round((Date.now() - startedAt) / 100) / 10,
        });
    } catch (error) {
        results.push({
            id: sample.id,
            expectedGrade: sample.grade,
            usable: false,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

const usable = results.filter(result => result.usable);
const matches = usable.filter(result => result.gradeMatch).length;
const withExpectedBlockers = usable.filter(result => result.expectedBlockers.length > 0);
const expectedBlockerCount = withExpectedBlockers.reduce((total, result) => total + result.expectedBlockers.length, 0);
const blockerHits = withExpectedBlockers.reduce((total, result) => total + result.blockerHits, 0);
const deSamples = usable.filter(result => ['D', 'E'].includes(result.expectedGrade));
const abOnDE = deSamples.filter(result => ['A', 'B'].includes(result.predictedGrade)).length;
const agreement = usable.length ? matches / usable.length : null;
const blockerRecall = expectedBlockerCount ? blockerHits / expectedBlockerCount : null;
const abRateOnDE = deSamples.length ? abOnDE / deSamples.length : null;

const complete = samples.length >= 30 && usable.length / samples.length >= 0.8;
const passed = complete
    && agreement >= 0.5
    && (blockerRecall === null || blockerRecall >= 0.5)
    && (abRateOnDE === null || abRateOnDE <= 0.2);

const report = {
    model,
    promptVersion: POLICY_REPORT_PROMPT_VERSION,
    sampleCount: samples.length,
    usableCount: usable.length,
    agreement,
    blockerRecall,
    abRateOnDE,
    gateB: !complete ? 'incomplete' : passed ? 'pass' : 'fail',
    thresholds: { minSamples: 30, minUsableShare: 0.8, minAgreement: 0.5, minBlockerRecall: 0.5, maxAbRateOnDE: 0.2 },
    results,
};
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
