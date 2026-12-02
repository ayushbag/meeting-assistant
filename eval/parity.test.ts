import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { config as loadEnv } from 'dotenv';
import { expect, test, vi } from 'vitest';

import {
    createGeminiTextProvider,
    createOpenRouterTextProvider,
    type TextGenerationProvider,
} from '../packages/ai/src/index.js';

const workerEnv = loadEnv({
    path: resolve(process.cwd(), 'apps/worker/.env'),
    override: true,
    quiet: true,
}).parsed ?? {};

vi.mock('../apps/worker/src/config/ai.config.js', () => ({
    ai: {
        text: {
            generateStructured: vi.fn(),
            generateText: vi.fn(),
        },
    },
}));

import { classifyMeeting } from '../apps/worker/src/services/intelligence/classifier.js';
import { verifyEvidence } from '../apps/worker/src/services/intelligence/evidence.js';
import { extractIntelligence } from '../apps/worker/src/services/intelligence/extractor.js';
import { routeMeeting } from '../apps/worker/src/services/intelligence/router.js';
import { segmentTranscript } from '../apps/worker/src/services/intelligence/segmenter.js';
import { fixtures, type EvalFixture, type EvalRoute } from './fixtures.js';

const OBJECT_FIELDS_BY_ROUTE: Record<EvalRoute, string[]> = {
    business: ['decisions', 'discussionPoints', 'risks'],
    lecture: ['concepts'],
    standup: ['completedWork', 'currentWork', 'blockers'],
    review: ['reviewedItems', 'findings'],
    sales: ['customerNeeds', 'objections'],
    interview: ['candidateSignals'],
    brainstorm: ['ideas', 'evaluations'],
    generic: [],
};

interface ProviderRun {
    id: 'gemini' | 'openrouter';
    model: string;
    provider: TextGenerationProvider;
}

interface FixtureParity {
    fixtureId: string;
    classificationCorrect: boolean | null;
    routeCorrect: boolean | null;
    extraction: {
        truePositive: number;
        falsePositive: number;
        falseNegative: number;
    } | null;
    error: string | null;
}

interface ProviderParity {
    id: ProviderRun['id'];
    model: string;
    fixtures: FixtureParity[];
    totals: {
        classification: { correct: number; total: number; accuracy: number };
        route: { correct: number; total: number; accuracy: number };
        extraction: {
            truePositive: number;
            falsePositive: number;
            falseNegative: number;
            precision: number | null;
            recall: number | null;
        };
    };
}

const live = process.env.RUN_LIVE_PROVIDER_PARITY === '1';

const geminiModel = workerEnv.GEMINI_MODEL ?? process.env.GEMINI_MODEL ?? '';
const openRouterModel =
    workerEnv.OPENROUTER_MODEL ?? process.env.OPENROUTER_MODEL ?? 'openrouter/free';
const openRouterTimeoutMs = Number(
    workerEnv.OPENROUTER_TIMEOUT_MS ?? process.env.OPENROUTER_TIMEOUT_MS ?? 120_000,
);

const providersForRun = (): ProviderRun[] => {
    const geminiKey = workerEnv.GEMINI_API_KEY ?? process.env.GEMINI_API_KEY;
    const openRouterKey = workerEnv.OPENROUTER_API_KEY ?? process.env.OPENROUTER_API_KEY;

    if (!geminiKey) throw new Error('GEMINI_API_KEY is required for live parity');
    if (!openRouterKey) throw new Error('OPENROUTER_API_KEY is required for live parity');
    if (!geminiModel) throw new Error('GEMINI_MODEL is required for live parity');

    return [
        {
            id: 'gemini',
            model: geminiModel,
            provider: createGeminiTextProvider({
                provider: 'gemini',
                apiKey: geminiKey,
                model: geminiModel,
            }),
        },
        {
            id: 'openrouter',
            model: openRouterModel,
            provider: createOpenRouterTextProvider({
                provider: 'openrouter',
                apiKey: openRouterKey,
                model: openRouterModel,
                baseUrl:
                    workerEnv.OPENROUTER_BASE_URL ??
                    process.env.OPENROUTER_BASE_URL ??
                    'https://openrouter.ai/api/v1',
                timeoutMs: openRouterTimeoutMs,
            }),
        },
    ];
};

const EXTRACTION_MATCH_THRESHOLD = 0.5;

const STOP_WORDS = new Set([
    'the',
    'and',
    'for',
    'with',
    'that',
    'this',
    'from',
    'into',
    'will',
    'would',
    'should',
    'could',
    'have',
    'has',
    'had',
    'are',
    'was',
    'were',
    'our',
    'their',
    'they',
    'them',
    'you',
    'your',
    'its',
    'his',
    'her',
    'about',
    'after',
    'before',
    'when',
    'where',
    'what',
    'which',
    'then',
    'than',
    'there',
    'here',
]);

interface ComparableItem {
    kind: string;
    text: string;
    verified: boolean;
}

const normalizedText = (text: string): string =>
    text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const tokensFor = (text: string): Set<string> =>
    new Set(
        normalizedText(text)
            .split(' ')
            .filter((token) => token.length > 2 && !STOP_WORDS.has(token)),
    );

const textSimilarity = (left: string, right: string): number => {
    if (normalizedText(left) === normalizedText(right)) return 1;

    const leftTokens = tokensFor(left);
    const rightTokens = tokensFor(right);
    if (leftTokens.size === 0 || rightTokens.size === 0) return 0;

    let intersection = 0;
    for (const token of leftTokens) {
        if (rightTokens.has(token)) intersection += 1;
    }

    return intersection / (leftTokens.size + rightTokens.size - intersection);
};

const collectExtractedItems = (
    intelligence: Record<string, any>,
    route: EvalRoute,
): ComparableItem[] => {
    const entries: ComparableItem[] = [];
    const add = (kind: string, text: unknown, evidence: any): void => {
        entries.push({
            kind,
            text: typeof text === 'string' ? text : '',
            verified: evidence?.verified === true,
        });
    };

    for (const item of intelligence.actionItems ?? []) {
        add('actionItem', item.task, item.evidence);
    }
    for (const item of intelligence.importantMoments ?? []) {
        add('importantMoment', item.summary, item.evidence);
    }
    for (const item of intelligence.decisions ?? []) {
        add('decision', item.decision, item.evidence);
    }
    for (const field of OBJECT_FIELDS_BY_ROUTE[route]) {
        if (field === 'decisions') continue;

        for (const item of intelligence[field] ?? []) {
            add(`finding:${field}`, item.label, item.evidence);
        }
    }

    return entries;
};

const matchExtraction = (
    expected: Array<{ kind: string; text: string }>,
    predictions: ComparableItem[],
): { truePositive: number; falsePositive: number; falseNegative: number } => {
    const verified = predictions
        .map((prediction, index) => ({ ...prediction, index }))
        .filter((prediction) => prediction.verified);
    const used = new Set<number>();
    let truePositive = 0;

    for (const item of expected) {
        let bestIndex = -1;
        let bestScore = 0;

        for (const prediction of verified) {
            if (used.has(prediction.index) || prediction.kind !== item.kind) continue;

            const score = textSimilarity(item.text, prediction.text);
            if (score > bestScore) {
                bestScore = score;
                bestIndex = prediction.index;
            }
        }

        if (bestIndex >= 0 && bestScore >= EXTRACTION_MATCH_THRESHOLD) {
            used.add(bestIndex);
            truePositive += 1;
        }
    }

    return {
        truePositive,
        falsePositive: predictions.filter(
            (prediction, index) => !prediction.verified || !used.has(index),
        ).length,
        falseNegative: expected.length - truePositive,
    };
};

const routeFromPipeline = (pipeline: { meetingType: string }): EvalRoute =>
    pipeline.meetingType === 'other'
        ? 'generic'
        : (pipeline.meetingType as EvalRoute);

const round = (value: number): number => Math.round(value * 1000) / 1000;

const formatMetric = (value: number | null): string =>
    value === null ? 'n/a' : String(value);

const scoreFixture = async (
    fixture: EvalFixture,
    provider: TextGenerationProvider,
): Promise<FixtureParity> => {
    try {
        const classification = await classifyMeeting(fixture.transcript, provider);
        const pipeline = routeMeeting(classification);
        const actualRoute = routeFromPipeline(pipeline);

        const extracted = await extractIntelligence(
            fixture.transcript,
            pipeline,
            provider,
        );
        const verified = verifyEvidence(
            extracted,
            segmentTranscript(fixture.transcript),
        );

        const expectedItems = fixture.items.map((item) => ({
            kind: item.kind,
            text: item.text,
        }));
        const predictions = collectExtractedItems(
            verified as Record<string, any>,
            actualRoute,
        );

        return {
            fixtureId: fixture.id,
            classificationCorrect:
                classification.meetingType === fixture.expectedClassification.meetingType,
            routeCorrect: actualRoute === fixture.expectedClassification.route,
            extraction: matchExtraction(expectedItems, predictions),
            error: null,
        };
    } catch (error) {
        return {
            fixtureId: fixture.id,
            classificationCorrect: null,
            routeCorrect: null,
            extraction: null,
            error: error instanceof Error ? error.message : String(error),
        };
    }
};

const summarize = (run: ProviderRun, fixturesToRun: EvalFixture[]): ProviderParity => {
    const results = run.fixtures;
    const classificationCorrect = results.filter(
        (fixture) => fixture.classificationCorrect === true,
    ).length;
    const routeCorrect = results.filter((fixture) => fixture.routeCorrect === true).length;
    const extraction = results.reduce(
        (total, fixture) => {
            if (!fixture.extraction) return total;
            return {
                truePositive: total.truePositive + fixture.extraction.truePositive,
                falsePositive: total.falsePositive + fixture.extraction.falsePositive,
                falseNegative: total.falseNegative + fixture.extraction.falseNegative,
            };
        },
        { truePositive: 0, falsePositive: 0, falseNegative: 0 },
    );

    const predicted = extraction.truePositive + extraction.falsePositive;
    const expected = extraction.truePositive + extraction.falseNegative;

    return {
        id: run.id,
        model: run.model,
        fixtures: results,
        totals: {
            classification: {
                correct: classificationCorrect,
                total: fixturesToRun.length,
                accuracy: round(classificationCorrect / fixturesToRun.length),
            },
            route: {
                correct: routeCorrect,
                total: fixturesToRun.length,
                accuracy: round(routeCorrect / fixturesToRun.length),
            },
            extraction: {
                ...extraction,
                precision:
                    predicted === 0 ? null : round(extraction.truePositive / predicted),
                recall: expected === 0 ? null : round(extraction.truePositive / expected),
            },
        },
    };
};

const formatMarkdown = (runs: ProviderParity[], fixtureCount: number): string => {
    const lines = [
        '# Live provider parity',
        '',
        'Generated by `pnpm parity`. This is an opt-in live-provider comparison,',
        'not the deterministic A4 regression baseline.',
        '',
        `Fixtures: ${fixtureCount}. Models are whatever was configured in the worker env.`,
        '',
        'Extraction matching uses normalized token overlap (Jaccard >= 0.5) because',
        'live models paraphrase. The deterministic A4 gate still uses exact matching.',
        '',
        '| Provider | Model | Class accuracy | Route accuracy | Precision / recall | Errors |',
        '| --- | --- | ---: | ---: | ---: | ---: |',
    ];

    for (const run of runs) {
        lines.push(
            `| ${run.id} | ${run.model} | ${run.totals.classification.accuracy} | ${run.totals.route.accuracy} | ${formatMetric(run.totals.extraction.precision)} / ${formatMetric(run.totals.extraction.recall)} | ${run.fixtures.filter((fixture) => fixture.error).length} |`,
        );
    }

    lines.push('', '## Fixtures', '');
    lines.push('| Fixture | Provider | Class | Route | TP / FP / FN | Error |');
    lines.push('| --- | --- | --- | --- | --- | --- |');

    for (const run of runs) {
        for (const fixture of run.fixtures) {
            lines.push(
                `| ${fixture.fixtureId} | ${run.id} | ${fixture.classificationCorrect === null ? 'error' : fixture.classificationCorrect ? 'pass' : 'FAIL'} | ${fixture.routeCorrect === null ? 'error' : fixture.routeCorrect ? 'pass' : 'FAIL'} | ${fixture.extraction ? `${fixture.extraction.truePositive} / ${fixture.extraction.falsePositive} / ${fixture.extraction.falseNegative}` : 'n/a'} | ${fixture.error ? fixture.error.replace(/\|/g, '\\|') : ''} |`,
            );
        }
    }

    lines.push('', '');
    return lines.join('\n');
};

test.skipIf(!live)(
    'compares live Gemini and OpenRouter text generation',
    { timeout: 15 * 60_000 },
    async () => {
        const providers = providersForRun();
        const limit = Number(process.env.PARITY_LIMIT ?? fixtures.length);
        const fixturesToRun = fixtures.slice(
            0,
            Number.isFinite(limit) && limit > 0 ? Math.min(limit, fixtures.length) : fixtures.length,
        );

        const runs = providers.map((run) => ({ ...run, fixtures: [] as FixtureParity[] }));

        for (const fixture of fixturesToRun) {
            for (const run of runs) {
                const result = await scoreFixture(fixture, run.provider);
                run.fixtures.push(result);

                if (
                    result.error &&
                    /permission|unauthorized|invalid api key|management key/i.test(result.error)
                ) {
                    throw new Error(`${run.id} authentication failed: ${result.error}`);
                }
            }
        }

        const report = runs.map((run) => summarize(run, fixturesToRun));
        expect(report).toHaveLength(2);
        expect(report.some((run) => run.totals.classification.total > 0)).toBe(true);

        const outputDirectory = resolve(process.cwd(), 'documentation/eval');
        mkdirSync(outputDirectory, { recursive: true });
        writeFileSync(
            resolve(outputDirectory, 'provider-parity.json'),
            `${JSON.stringify({ version: 1, fixtureCount: fixturesToRun.length, providers: report }, null, 2)}\n`,
        );
        writeFileSync(
            resolve(outputDirectory, 'provider-parity.md'),
            formatMarkdown(report, fixturesToRun.length),
        );
    },
);
