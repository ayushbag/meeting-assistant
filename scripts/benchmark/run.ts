import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { buildRagDocuments } from '../../apps/worker/src/services/rag/document-builder.js';
import type { MeetingIntelligencePayload } from '../../apps/worker/src/services/rag/document-builder.js';
import { verifyEvidence } from '../../apps/worker/src/services/intelligence/evidence.js';
import type { EvidenceTimeSegment } from '../../apps/worker/src/services/intelligence/evidence.js';
import { genericPrompt } from '../../apps/worker/src/services/intelligence/prompts/generic/v1.js';
import { genericIntelligenceSchema } from '../../apps/worker/src/services/intelligence/schemas/generic.js';
import type { CommonIntelligence } from '../../apps/worker/src/services/intelligence/schemas/common.js';
import { segmentTranscript } from '../../apps/worker/src/services/intelligence/segmenter.js';
import type { TranscriptSegment } from '../../apps/worker/src/services/intelligence/segmenter.js';
import { chunkTranscript } from '../../packages/rag/src/chunker.js';
import {
    calculateCost,
    estimateTokens,
    formatMarkdown,
    loadPricing,
    percentile,
    round,
    summarizeStage,
} from './lib.js';
import type {
    BenchmarkReport,
    FixtureBenchmark,
    StageMetric,
} from './lib.js';

const STAGES = [
    'intelligence.segment',
    'intelligence.parse',
    'intelligence.verify.segment',
    'intelligence.merge',
    'intelligence.verify.merged',
    'rag.chunk',
    'rag.documents',
] as const;

type Stage = (typeof STAGES)[number];
type StageSamples = Record<Stage, number[]>;

const DEFAULT_MINUTES = [15, 30, 60, 120];
const DEFAULT_ITERATIONS = 20;
const DEFAULT_WARMUP = 3;
const WORDS_PER_MINUTE = 150;
const SEGMENT_MAX_CHARS = 12_000;
const SEGMENT_MAX_TOKENS = 3_000;
const SEGMENT_OVERLAP_CHARS = 800;

const SENTENCES = [
    'We reviewed the release plan and the remaining risks.',
    'The team agreed to keep the current scope for this week.',
    'A follow-up is needed for the customer onboarding issue.',
    'The latest metrics look stable compared with last month.',
    'We need a clearer owner for the migration checklist.',
    'The group discussed the tradeoff between speed and quality.',
    'Several open questions remain about the rollout schedule.',
    'The next checkpoint is a short review with the stakeholders.',
    'This item should be documented before the next meeting.',
    'The proposal was accepted with a small wording change.',
    'We should verify the dependency before committing to the date.',
    'The support team reported fewer incidents after the fix.',
];
const SPEAKERS = ['Speaker 1', 'Speaker 2', 'Speaker 3'];

interface PipelineResult {
    segments: TranscriptSegment[];
    perSegment: CommonIntelligence[];
    merged: CommonIntelligence;
    chunks: ReturnType<typeof chunkTranscript>;
    documents: ReturnType<typeof buildRagDocuments>;
}

function readOption(name: string): string | undefined {
    const index = process.argv.indexOf(`--${name}`);

    if (index === -1) {
        return undefined;
    }

    return process.argv[index + 1];
}

function hasFlag(name: string): boolean {
    return process.argv.includes(`--${name}`);
}

function readPositiveInteger(name: string, fallback: number): number {
    const raw = readOption(name);

    if (raw === undefined) {
        return fallback;
    }

    const parsed = Number.parseInt(raw, 10);

    if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`--${name} must be a positive integer`);
    }

    return parsed;
}

function readMinutes(): number[] {
    const raw = readOption('minutes');

    if (raw === undefined) {
        return DEFAULT_MINUTES;
    }

    const minutes = raw
        .split(',')
        .map((value) => Number.parseInt(value.trim(), 10));

    if (
        minutes.length === 0 ||
        minutes.some((value) => !Number.isFinite(value) || value <= 0)
    ) {
        throw new Error('--minutes must be a comma-separated list of positive integers');
    }

    return minutes;
}

function buildTranscript(minutes: number): string {
    const targetWords = minutes * WORDS_PER_MINUTE;
    const lines: string[] = [];

    let words = 0;
    let lineIndex = 0;

    while (words < targetWords) {
        const sentence = SENTENCES[lineIndex % SENTENCES.length] ?? '';
        const speaker = SPEAKERS[lineIndex % SPEAKERS.length] ?? 'Unknown';
        const sentenceWords = sentence.split(/\s+/).filter(Boolean).length;

        lines.push(`${speaker}: ${sentence}`);
        words += sentenceWords;
        lineIndex += 1;
    }

    return lines.join('\n');
}

function stripSpeakerPrefixes(text: string): string {
    return text
        .split('\n')
        .map((line) => {
            const trimmed = line.trim();
            const match = trimmed.match(/^[^:]{1,40}:\s*(.+)$/);

            return match?.[1] ?? trimmed;
        })
        .join('\n');
}

function firstQuote(text: string): string {
    const firstLine = text.split('\n')[0]?.trim() ?? '';
    const match = firstLine.match(/^[^:]{1,40}:\s*(.+)$/);

    return (match?.[1] ?? firstLine).slice(0, 120);
}

function buildCannedIntelligence(
    segment: TranscriptSegment,
    index: number,
): CommonIntelligence {
    const quote = firstQuote(segment.text);

    return {
        keyTopics: [`topic-${index % 5}`],
        participants: [{ name: 'Speaker 1' }, { name: 'Speaker 2' }],
        importantMoments: [
            {
                summary: `moment-${index}`,
                evidence: { quote },
            },
        ],
        openQuestions: [`question-${index}`],
        outcomes: [`outcome-${index}`],
        actionItems: [
            {
                task: `action-${index}`,
                evidence: { quote },
            },
        ],
    };
}

function buildUtteranceSegments(
    transcript: string,
    audioSeconds: number,
): EvidenceTimeSegment[] {
    const lines = transcript.split('\n').filter(Boolean);
    const totalChars = lines.reduce((sum, line) => sum + line.length, 0);

    let consumedChars = 0;

    return lines.map((line, index) => {
        const speaker = line.match(/^([^:]{1,40}):\s*(.+)$/)?.[1];
        const startMs = Math.floor(
            (consumedChars / Math.max(totalChars, 1)) * audioSeconds * 1000,
        );

        consumedChars += line.length;

        const endMs = Math.max(
            startMs + 1,
            Math.floor(
                (consumedChars / Math.max(totalChars, 1)) * audioSeconds * 1000,
            ),
        );

        return {
            id: `utterance-${index + 1}`,
            ordinal: index + 1,
            startMs,
            endMs,
            text: stripSpeakerPrefixes(line),
            speakerLabel: speaker ?? 'Unknown',
        };
    });
}

function dedupeBy<T>(items: T[], getKey: (item: T) => string): T[] {
    const seen = new Set<string>();

    return items.filter((item) => {
        const key = getKey(item).trim().toLowerCase();

        if (seen.has(key)) {
            return false;
        }

        seen.add(key);
        return true;
    });
}

function mergeIntelligence(items: CommonIntelligence[]): CommonIntelligence {
    const participants = new Map<string, { name: string; role?: string }>();

    for (const item of items) {
        for (const participant of item.participants) {
            participants.set(participant.name, participant);
        }
    }

    return {
        keyTopics: dedupeBy(
            items.flatMap((item) => item.keyTopics),
            (item) => item,
        ),
        participants: [...participants.values()],
        importantMoments: dedupeBy(
            items.flatMap((item) => item.importantMoments),
            (item) => item.summary,
        ),
        openQuestions: dedupeBy(
            items.flatMap((item) => item.openQuestions),
            (item) => item,
        ),
        outcomes: dedupeBy(
            items.flatMap((item) => item.outcomes),
            (item) => item,
        ),
        actionItems: dedupeBy(
            items.flatMap((item) => item.actionItems),
            (item) => `${item.task}:${item.owner ?? ''}`,
        ),
    };
}

function measure<T>(
    samples: StageSamples | undefined,
    stage: Stage,
    callback: () => T,
): T {
    const start = performance.now();
    const result = callback();

    if (samples) {
        samples[stage].push(performance.now() - start);
    }

    return result;
}

function createSamples(): StageSamples {
    return Object.fromEntries(STAGES.map((stage) => [stage, []])) as StageSamples;
}

function runPipeline(
    meetingId: string,
    transcript: string,
    audioSeconds: number,
    samples?: StageSamples,
): PipelineResult {
    const segments = measure(samples, 'intelligence.segment', () =>
        segmentTranscript(transcript, SEGMENT_MAX_CHARS, {
            maxTokens: SEGMENT_MAX_TOKENS,
            overlapChars: SEGMENT_OVERLAP_CHARS,
        }),
    );

    const perSegment = measure(samples, 'intelligence.parse', () =>
        segments.map((segment, index) => {
            const canned = buildCannedIntelligence(segment, index);
            const parsed = JSON.parse(JSON.stringify(canned)) as unknown;

            return genericIntelligenceSchema.parse(parsed);
        }),
    );

    const timeSegments = buildUtteranceSegments(transcript, audioSeconds);

    measure(samples, 'intelligence.verify.segment', () => {
        perSegment.forEach((intelligence, index) => {
            const segment = segments[index];

            if (!segment) {
                return;
            }

            verifyEvidence(intelligence, [segment], timeSegments);
        });
    });

    const merged = measure(samples, 'intelligence.merge', () =>
        mergeIntelligence(perSegment),
    );

    const verified = measure(samples, 'intelligence.verify.merged', () =>
        verifyEvidence(merged, segments, timeSegments),
    );

    const chunks = measure(samples, 'rag.chunk', () =>
        chunkTranscript(meetingId, transcript, timeSegments),
    );

    const payload: MeetingIntelligencePayload = {
        classification: { goal: 'Benchmark synthetic meeting' },
        intelligence: verified,
    };

    const documents = measure(samples, 'rag.documents', () =>
        buildRagDocuments(meetingId, payload),
    );

    return { segments, perSegment, merged: verified, chunks, documents };
}

function buildFixtureReport(
    minutes: number,
    result: PipelineResult,
    transcript: string,
    totalSamples: number[],
    samples: StageSamples,
    pricing: ReturnType<typeof loadPricing>,
): FixtureBenchmark {
    const audioSeconds = minutes * 60;
    const stages: Record<string, StageMetric> = {};

    for (const stage of STAGES) {
        stages[stage] = summarizeStage(stage, samples[stage]);
    }

    const extractionP50Ms = round(
        stages['intelligence.segment']!.p50Ms +
            stages['intelligence.parse']!.p50Ms +
            stages['intelligence.verify.segment']!.p50Ms +
            stages['intelligence.merge']!.p50Ms +
            stages['intelligence.verify.merged']!.p50Ms,
    );
    const extractionP95Ms = round(
        stages['intelligence.segment']!.p95Ms +
            stages['intelligence.parse']!.p95Ms +
            stages['intelligence.verify.segment']!.p95Ms +
            stages['intelligence.merge']!.p95Ms +
            stages['intelligence.verify.merged']!.p95Ms,
    );
    const pipelineP50Ms = percentile(totalSamples, 50);
    const pipelineP95Ms = percentile(totalSamples, 95);

    const classificationInput = estimateTokens(transcript) + 450;
    const schemaTokens = estimateTokens(
        JSON.stringify(genericIntelligenceSchema.toJSONSchema()),
    );
    const extractionInput = result.segments.reduce(
        (sum, segment) =>
            sum + estimateTokens(genericPrompt(segment.text)) + schemaTokens,
        0,
    );
    const extractionOutput = result.perSegment.reduce(
        (sum, intelligence) => sum + estimateTokens(JSON.stringify(intelligence)),
        0,
    );
    const mergeInput =
        estimateTokens(JSON.stringify(result.perSegment)) + 700;
    const mergeOutput = estimateTokens(JSON.stringify(result.merged));
    const totalInput = classificationInput + extractionInput + mergeInput;
    const totalOutput = extractionOutput + mergeOutput;
    const total = totalInput + totalOutput;

    const cost = calculateCost(pricing, {
        inputTokens: totalInput,
        outputTokens: totalOutput,
        audioSeconds,
    });
    const meetingHours = minutes / 60;

    const bottleneckStage = STAGES.reduce((best, stage) =>
        stages[stage]!.p50Ms > stages[best]!.p50Ms ? stage : best,
    );
    const bottleneck: FixtureBenchmark['bottleneck'] = {
        stage: bottleneckStage,
        share: pipelineP50Ms
            ? round(stages[bottleneckStage]!.p50Ms / pipelineP50Ms)
            : 0,
    };

    return {
        id: `synthetic-${minutes}m`,
        minutes,
        audioSeconds,
        transcriptChars: transcript.length,
        segments: result.segments.length,
        chunks: result.chunks.length,
        documents: result.documents.length,
        stages,
        timings: {
            extractionP50Ms,
            extractionP95Ms,
            pipelineP50Ms,
            pipelineP95Ms,
            extractionRtf: round(extractionP50Ms / 1000 / audioSeconds, 8),
            pipelineRtf: round(pipelineP50Ms / 1000 / audioSeconds, 8),
        },
        tokens: {
            estimated: true,
            classificationInput,
            extractionInput,
            extractionOutput,
            mergeInput,
            mergeOutput,
            totalInput,
            totalOutput,
            total,
        },
        cost: {
            ...cost,
            perMeetingHourFreeTierUsd:
                cost.freeTierUsd === null
                    ? null
                    : round(cost.freeTierUsd / meetingHours, 6),
            perMeetingHourPaidUsd:
                cost.paidUsd === null
                    ? null
                    : round(cost.paidUsd / meetingHours, 6),
        },
        bottleneck,
    };
}

function printHelp(): void {
    console.log(`Usage: pnpm benchmark [options]

Options:
  --minutes <list>     Comma-separated synthetic meeting lengths. Default: 15,30,60,120
  --iterations <n>     Measured iterations per fixture. Default: ${DEFAULT_ITERATIONS}
  --warmup <n>         Warmup iterations per fixture. Default: ${DEFAULT_WARMUP}
  --pricing <path>     Pricing JSON path. Default: scripts/benchmark/pricing.json
  --out <path>         Output directory. Default: documentation/benchmarks
  --help               Show this help and exit.
`);
}

function main(): void {
    if (hasFlag('help')) {
        printHelp();
        return;
    }

    const scriptDirectory = fileURLToPath(new URL('.', import.meta.url));
    const repoRoot = resolve(scriptDirectory, '../..');
    const minutes = readMinutes();
    const iterations = readPositiveInteger('iterations', DEFAULT_ITERATIONS);
    const warmup = readPositiveInteger('warmup', DEFAULT_WARMUP);
    const pricingPath = resolve(
        repoRoot,
        readOption('pricing') ?? 'scripts/benchmark/pricing.json',
    );
    const outputDirectory = resolve(
        repoRoot,
        readOption('out') ?? 'documentation/benchmarks',
    );
    const pricing = loadPricing(pricingPath);
    const paid = pricing.providers.gemini.paid;
    const paidRatesConfigured =
        paid.inputPer1M !== null ||
        paid.outputPer1M !== null ||
        paid.audioPerMinute !== null;

    const fixtures: FixtureBenchmark[] = [];

    for (const fixtureMinutes of minutes) {
        const transcript = buildTranscript(fixtureMinutes);
        const audioSeconds = fixtureMinutes * 60;
        const meetingId = `benchmark-${fixtureMinutes}m`;

        for (let index = 0; index < warmup; index += 1) {
            runPipeline(meetingId, transcript, audioSeconds);
        }

        const samples = createSamples();
        const totalSamples: number[] = [];
        let result: PipelineResult | null = null;

        for (let index = 0; index < iterations; index += 1) {
            const start = performance.now();
            result = runPipeline(meetingId, transcript, audioSeconds, samples);
            totalSamples.push(performance.now() - start);
        }

        if (!result) {
            throw new Error(`No benchmark result for ${fixtureMinutes} minutes`);
        }

        fixtures.push(
            buildFixtureReport(
                fixtureMinutes,
                result,
                transcript,
                totalSamples,
                samples,
                pricing,
            ),
        );

        const fixture = fixtures[fixtures.length - 1]!;
        console.log(
            `[benchmark] ${fixture.id}: pipeline p50 ${fixture.timings.pipelineP50Ms} ms, extraction RTF ${fixture.timings.extractionRtf}, bottleneck ${fixture.bottleneck.stage}`,
        );
    }

    const totalAudioSeconds = fixtures.reduce(
        (sum, fixture) => sum + fixture.audioSeconds,
        0,
    );
    const totalFreeTierUsd = fixtures.every(
        (fixture) => fixture.cost.freeTierUsd !== null,
    )
        ? round(
              fixtures.reduce(
                  (sum, fixture) => sum + (fixture.cost.freeTierUsd ?? 0),
                  0,
              ),
              6,
          )
        : null;
    const totalPaidUsd = fixtures.every(
        (fixture) => fixture.cost.paidUsd !== null,
    )
        ? round(
              fixtures.reduce(
                  (sum, fixture) => sum + (fixture.cost.paidUsd ?? 0),
                  0,
              ),
              6,
          )
        : null;
    const meetingHours = round(
        fixtures.reduce((sum, fixture) => sum + fixture.minutes / 60, 0),
        3,
    );
    const totalExtractionP50Ms = round(
        fixtures.reduce(
            (sum, fixture) => sum + fixture.timings.extractionP50Ms,
            0,
        ),
    );
    const totalExtractionP95Ms = round(
        fixtures.reduce(
            (sum, fixture) => sum + fixture.timings.extractionP95Ms,
            0,
        ),
    );
    const totalPipelineP50Ms = round(
        fixtures.reduce((sum, fixture) => sum + fixture.timings.pipelineP50Ms, 0),
    );
    const totalPipelineP95Ms = round(
        fixtures.reduce((sum, fixture) => sum + fixture.timings.pipelineP95Ms, 0),
    );

    const report: BenchmarkReport = {
        version: 1,
        mode: 'deterministic-offline',
        generatedAt: new Date().toISOString(),
        pricing: {
            asOf: pricing.asOf,
            currency: pricing.currency,
            source: pricing.source,
            paidRatesConfigured,
        },
        fixtures,
        totals: {
            fixtures: fixtures.length,
            meetingHours,
            extractionP50Ms: totalExtractionP50Ms,
            extractionP95Ms: totalExtractionP95Ms,
            pipelineP50Ms: totalPipelineP50Ms,
            pipelineP95Ms: totalPipelineP95Ms,
            extractionRtf: round(
                totalExtractionP50Ms / 1000 / totalAudioSeconds,
                8,
            ),
            pipelineRtf: round(
                totalPipelineP50Ms / 1000 / totalAudioSeconds,
                8,
            ),
            totalInputTokens: fixtures.reduce(
                (sum, fixture) => sum + fixture.tokens.totalInput,
                0,
            ),
            totalOutputTokens: fixtures.reduce(
                (sum, fixture) => sum + fixture.tokens.totalOutput,
                0,
            ),
            totalTokens: fixtures.reduce(
                (sum, fixture) => sum + fixture.tokens.total,
                0,
            ),
            freeTierUsd: totalFreeTierUsd,
            paidUsd: totalPaidUsd,
            perMeetingHourFreeTierUsd:
                totalFreeTierUsd === null
                    ? null
                    : round(totalFreeTierUsd / meetingHours, 6),
            perMeetingHourPaidUsd:
                totalPaidUsd === null
                    ? null
                    : round(totalPaidUsd / meetingHours, 6),
        },
        limitations: [
            'Synthetic transcripts are generated at 150 words per minute; they are not real audio.',
            'Provider calls are replaced with canned intelligence objects, so classification and extraction model latency are not measured.',
            'Token counts are estimated at four characters per token, not provider-reported usage.',
            'Free-tier cost is zero by definition and does not represent paid-provider pricing or quota limits.',
            'Paid rates are intentionally left unconfigured until a dated, sourced pricing table is added.',
            'Stage timings are machine-dependent and should not be used as a CI latency gate.',
            'RAG indexing and retrieval are outside this benchmark; only local chunking and document construction are timed.',
        ],
    };

    mkdirSync(outputDirectory, { recursive: true });
    writeFileSync(
        join(outputDirectory, 'latest.json'),
        `${JSON.stringify(report, null, 2)}\n`,
        'utf8',
    );
    writeFileSync(
        join(outputDirectory, 'latest.md'),
        formatMarkdown(report),
        'utf8',
    );

    console.log(
        `[benchmark] wrote ${join(outputDirectory, 'latest.json')} and latest.md`,
    );
}

main();
