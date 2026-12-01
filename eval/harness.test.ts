import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, test, vi } from 'vitest';

const state = vi.hoisted(() => {
    const tokenize = (text: string): string[] =>
        text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

    const objectFieldsByRoute: Record<string, string[]> = {
        business: ['decisions', 'discussionPoints', 'risks'],
        lecture: ['concepts'],
        standup: ['completedWork', 'currentWork', 'blockers'],
        review: ['reviewedItems', 'findings'],
        sales: ['customerNeeds', 'objections'],
        interview: ['candidateSignals'],
        brainstorm: ['ideas', 'evaluations'],
        generic: [],
    };

    const stringFieldsByRoute: Record<string, string[]> = {
        business: [],
        lecture: ['learningObjectives'],
        standup: [],
        review: [],
        sales: ['nextSteps'],
        interview: ['roleRequirements', 'questionsAsked'],
        brainstorm: ['selectedIdeas'],
        generic: [],
    };

    const routeFromSchema = (jsonSchema: unknown): string => {
        const properties = (jsonSchema as { properties?: Record<string, unknown> } | undefined)
            ?.properties;

        if (properties?.decisions) return 'business';
        if (properties?.learningObjectives) return 'lecture';
        if (properties?.completedWork) return 'standup';
        if (properties?.reviewedItems) return 'review';
        if (properties?.customerNeeds) return 'sales';
        if (properties?.candidateSignals) return 'interview';
        if (properties?.ideas) return 'brainstorm';

        return 'generic';
    };

    const buildModelExtraction = (fixture: any, route: string) => {
        const output: Record<string, unknown> = {
            keyTopics: [],
            participants: [],
            importantMoments: [],
            openQuestions: [],
            outcomes: [],
            actionItems: [],
        };

        for (const field of objectFieldsByRoute[route] ?? []) {
            output[field] = [];
        }
        for (const field of stringFieldsByRoute[route] ?? []) {
            output[field] = [];
        }

        const omitted = new Set<string>(fixture.omitItems ?? []);

        const pushItem = (item: any): void => {
            if (omitted.has(item.text)) return;

            const evidence = { quote: item.evidence };

            if (item.kind === 'actionItem') {
                (output.actionItems as unknown[]).push({
                    task: item.text,
                    evidence,
                });
                return;
            }

            if (item.kind === 'decision') {
                if (!Array.isArray(output.decisions)) output.decisions = [];
                (output.decisions as unknown[]).push({
                    decision: item.text,
                    evidence,
                });
                return;
            }

            if (item.kind === 'importantMoment') {
                (output.importantMoments as unknown[]).push({
                    summary: item.text,
                    evidence,
                });
                return;
            }

            if (typeof item.kind === 'string' && item.kind.startsWith('finding:')) {
                const field = item.kind.slice('finding:'.length);
                if (!Array.isArray(output[field])) output[field] = [];
                (output[field] as unknown[]).push({
                    label: item.text,
                    evidence,
                });
            }
        };

        for (const item of fixture.items ?? []) pushItem(item);
        for (const item of fixture.noiseItems ?? []) pushItem(item);

        return output;
    };

    const allowedMeetingIds = (filter: unknown): Set<string> | null => {
        const must = (filter as { must?: unknown[] } | undefined)?.must ?? [];

        for (const condition of must) {
            const entry = condition as {
                key?: string;
                match?: { value?: string; any?: string[] };
            };

            if (entry.key !== 'meetingId') continue;

            if (typeof entry.match?.value === 'string') {
                return new Set([entry.match.value]);
            }
            if (Array.isArray(entry.match?.any)) {
                return new Set(entry.match.any);
            }
        }

        return null;
    };

    const scoreDocument = (queryText: string, content: string): number => {
        const queryTokens = [...new Set(tokenize(queryText))].filter(
            (token) => token.length > 1,
        );

        if (queryTokens.length === 0) return 0.1;

        const contentTokens = new Set(tokenize(content));
        const overlap =
            queryTokens.filter((token) => contentTokens.has(token)).length /
            queryTokens.length;

        if (overlap === 0) return 0.1;

        const phraseBonus = content
            .toLowerCase()
            .includes(queryText.toLowerCase().trim())
            ? 0.1
            : 0;

        return Math.min(0.98, 0.4 + overlap * 0.55 + phraseBonus);
    };

    const payloadFor = (document: any) => ({
        documentId: document.id,
        meetingId: document.meetingId,
        sourceType: document.sourceType,
        content: document.content,
        metadata: { quote: document.quote ?? document.content },
    });

    const self: any = {
        activeFixture: null,
        queryText: '',
        documents: [],
        tokenize,
        routeFromSchema,
        buildModelExtraction,
        allowedMeetingIds,
        scoreDocument,
        payloadFor,
        generateStructured: vi.fn(async ({ jsonSchema }: any) => {
            const fixture = self.activeFixture;

            if (jsonSchema?.properties?.meetingType) {
                return {
                    text: JSON.stringify({
                        meetingType: fixture.modelClassification.meetingType,
                        confidence: fixture.modelClassification.confidence,
                        goal: fixture.goal,
                        language: 'en',
                    }),
                };
            }

            const route = self.routeFromSchema(jsonSchema);
            return {
                text: JSON.stringify(self.buildModelExtraction(fixture, route)),
            };
        }),
        generateText: vi.fn(async ({ prompt }: any) => {
            const fixture = self.activeFixture;
            const qa = (fixture.qa as any[]).find((item) =>
                prompt.endsWith(`User question:\n${item.question}\n\nAnswer:`),
            );

            if (!qa || qa.expectNoAnswer) {
                return { text: 'NO_ANSWER_FOUND' };
            }

            return { text: qa.answer };
        }),
    };

    self.pointsFor = (queryText: string, filter: unknown, limit: number) =>
        self.documents
            .filter((document: any) => {
                const allowed = self.allowedMeetingIds(filter);
                return !allowed || allowed.has(document.meetingId);
            })
            .map((document: any) => ({
                id: `point:${document.id}`,
                score: self.scoreDocument(queryText, document.content),
                payload: self.payloadFor(document),
            }))
            .filter((point: any) => point.score > 0)
            .sort(
                (left: any, right: any) =>
                    right.score - left.score || left.payload.documentId.localeCompare(right.payload.documentId),
            )
            .slice(0, limit);

    return self;
});

vi.mock('../apps/worker/src/config/ai.config.js', () => ({
    ai: {
        text: {
            generateStructured: state.generateStructured,
            generateText: state.generateText,
        },
    },
}));

vi.mock('../packages/rag/src/config.js', () => ({
    ai: { text: { generateText: state.generateText } },
    embeddingConfig: { model: 'eval-embedding', outputDimensionality: 3 },
    qdrantConfig: {
        url: 'http://localhost:6333',
        collection: 'eval-collection',
        vectorSize: 3,
    },
    retrievalConfig: { topK: 5, scoreThreshold: 0.35 },
}));

vi.mock('../packages/rag/src/embeddings.js', () => ({
    embedText: vi.fn(async () => [0.1, 0.2, 0.3]),
}));

vi.mock('../packages/rag/src/qdrant.js', () => ({
    ensureQdrantCollection: vi.fn(async () => undefined),
    ensureQdrantSearchIndexes: vi.fn(async () => undefined),
    qdrantClient: {
        query: vi.fn(async (_collection: string, args: any) => ({
            points: state.pointsFor(state.queryText, args.filter, args.limit ?? 5),
        })),
        scroll: vi.fn(async (_collection: string, args: any) => ({
            points: state.pointsFor(state.queryText, args.filter, args.limit ?? 5).map(
                (point: any) => ({ id: point.id, payload: point.payload }),
            ),
            next_page_offset: null,
        })),
    },
}));

import { classifyMeeting } from '../apps/worker/src/services/intelligence/classifier.js';
import { verifyEvidence } from '../apps/worker/src/services/intelligence/evidence.js';
import { extractIntelligence } from '../apps/worker/src/services/intelligence/extractor.js';
import { routeMeeting } from '../apps/worker/src/services/intelligence/router.js';
import { segmentTranscript } from '../apps/worker/src/services/intelligence/segmenter.js';
import { generateRagAnswer } from '../packages/rag/src/answerer.js';
import { retrieveDocuments, searchDocuments } from '../packages/rag/src/retriever.js';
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

interface FixtureReport {
    id: string;
    classificationCorrect: boolean;
    routeCorrect: boolean;
    extraction: {
        truePositive: number;
        falsePositive: number;
        falseNegative: number;
    };
    retrieval: {
        queries: number;
        perMeetingHits: number;
        crossMeetingHits: number;
    };
    citationFaithful: boolean;
    failures: Array<{ metric: string; detail: string }>;
}

const itemKey = (item: { kind: string; text: string }): string =>
    item.kind.startsWith('finding:')
        ? `${item.kind}:${item.text}`
        : `${item.kind}:${item.text}`;

const collectExtractedItems = (
    intelligence: Record<string, any>,
    route: EvalRoute,
): Array<{ key: string; verified: boolean }> => {
    const entries: Array<{ key: string; verified: boolean }> = [];
    const add = (key: string, evidence: any): void => {
        entries.push({ key, verified: evidence?.verified === true });
    };

    for (const item of intelligence.actionItems ?? []) {
        add(`actionItem:${item.task}`, item.evidence);
    }
    for (const item of intelligence.importantMoments ?? []) {
        add(`importantMoment:${item.summary}`, item.evidence);
    }
    for (const item of intelligence.decisions ?? []) {
        add(`decision:${item.decision}`, item.evidence);
    }
    for (const field of OBJECT_FIELDS_BY_ROUTE[route]) {
        if (field === 'decisions') continue;

        for (const item of intelligence[field] ?? []) {
            add(`finding:${field}:${item.label}`, item.evidence);
        }
    }

    return entries;
};

const routeFromPipeline = (pipeline: { meetingType: string }): EvalRoute =>
    pipeline.meetingType === 'other'
        ? 'generic'
        : (pipeline.meetingType as EvalRoute);

const round = (value: number): number => Math.round(value * 1000) / 1000;

const escapeCell = (value: string): string => value.replace(/\|/g, '\\|');

const formatMarkdown = (report: {
    totals: {
        classification: { accuracy: number };
        route: { accuracy: number };
        extraction: { precision: number; recall: number };
        retrieval: { perMeetingHitAt5: number; crossMeetingHitAt5: number };
        citation: { faithfulness: number };
    };
    fixtures: FixtureReport[];
    failures: Array<{ fixtureId: string; metric: string; detail: string }>;
}): string => {
    const lines = [
        '# Offline evaluation baseline',
        '',
        'Generated by `pnpm eval:update`. Do not edit by hand.',
        '',
        'Scope: deterministic offline fakes with canned model outputs. This is a',
        'pipeline regression baseline, not a live-provider quality measurement.',
        '',
        '| Fixture | Class | Route | Precision / Recall | Hit@5 (meeting / cross) | Citation |',
        '| --- | --- | --- | --- | --- | --- |',
    ];

    for (const fixture of report.fixtures) {
        const totalPredictions =
            fixture.extraction.truePositive + fixture.extraction.falsePositive;
        const totalExpected =
            fixture.extraction.truePositive + fixture.extraction.falseNegative;
        const precision = totalPredictions ? round(fixture.extraction.truePositive / totalPredictions) : 1;
        const recall = totalExpected ? round(fixture.extraction.truePositive / totalExpected) : 1;

        lines.push(
            `| ${fixture.id} | ${fixture.classificationCorrect ? 'pass' : 'FAIL'} | ${fixture.routeCorrect ? 'pass' : 'FAIL'} | ${precision} / ${recall} | ${fixture.retrieval.perMeetingHits}/${fixture.retrieval.queries} / ${fixture.retrieval.crossMeetingHits}/${fixture.retrieval.queries} | ${fixture.citationFaithful ? 'pass' : 'FAIL'} |`,
        );
    }

    lines.push(
        '',
        '## Totals',
        '',
        `- Classification accuracy: ${report.totals.classification.accuracy}`,
        `- Route accuracy: ${report.totals.route.accuracy}`,
        `- Extraction precision / recall: ${report.totals.extraction.precision} / ${report.totals.extraction.recall}`,
        `- Retrieval hit@5 (per-meeting / cross-meeting): ${report.totals.retrieval.perMeetingHitAt5} / ${report.totals.retrieval.crossMeetingHitAt5}`,
        `- Citation faithfulness: ${report.totals.citation.faithfulness}`,
        '',
        '## Recorded failures',
        '',
    );

    if (report.failures.length === 0) {
        lines.push('None.');
    } else {
        for (const failure of report.failures) {
            lines.push(
                `- **${failure.fixtureId}** (${failure.metric}): ${escapeCell(failure.detail)}`,
            );
        }
    }

    lines.push('');
    return lines.join('\n');
};

test('publishes the deterministic offline evaluation baseline', async () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(15);
    expect(fixtures.length).toBeLessThanOrEqual(25);

    state.documents = fixtures.flatMap((fixture) =>
        fixture.documents.map((document) => ({
            ...document,
            meetingId: fixture.id,
        })),
    );

    const fixtureReports: FixtureReport[] = [];

    for (const fixture of fixtures) {
        state.activeFixture = fixture;
        state.queryText = '';

        const classification = await classifyMeeting(fixture.transcript);
        const pipeline = routeMeeting(classification);
        const actualRoute = routeFromPipeline(pipeline);

        const classificationCorrect =
            classification.meetingType === fixture.expectedClassification.meetingType;
        const routeCorrect =
            actualRoute === fixture.expectedClassification.route;

        const extracted = await extractIntelligence(fixture.transcript, pipeline);
        const verified = verifyEvidence(
            extracted,
            segmentTranscript(fixture.transcript),
        );

        const expectedKeys = fixture.items.map(itemKey);
        const expectedKeySet = new Set(expectedKeys);
        const predictions = collectExtractedItems(verified as Record<string, any>, actualRoute);
        const verifiedKeys = new Set(
            predictions.filter((entry) => entry.verified).map((entry) => entry.key),
        );

        const truePositive = expectedKeys.filter((key) => verifiedKeys.has(key)).length;
        const falsePositive = predictions.filter(
            (entry) => !expectedKeySet.has(entry.key) || !entry.verified,
        ).length;
        const falseNegative = expectedKeys.filter(
            (key) => !verifiedKeys.has(key),
        ).length;

        const failures: string[] = [];

        if (!classificationCorrect) {
            failures.push({
                metric: 'classification',
                detail: `expected ${fixture.expectedClassification.meetingType}, model returned ${classification.meetingType}`,
            });
        }
        if (!routeCorrect) {
            failures.push({
                metric: 'route',
                detail: `expected ${fixture.expectedClassification.route} route, got ${actualRoute}`,
            });
        }
        if (falsePositive > 0 || falseNegative > 0) {
            failures.push({
                metric: 'extraction',
                detail: `extraction fp=${falsePositive}, fn=${falseNegative}`,
            });
        }

        let retrievalQueries = 0;
        let perMeetingHits = 0;
        let crossMeetingHits = 0;

        for (const retrievalCase of fixture.retrieval) {
            retrievalQueries += 1;
            state.queryText = retrievalCase.query;

            const perMeeting = await retrieveDocuments(fixture.id, retrievalCase.query, {
                limit: 5,
            });
            const crossMeeting = await searchDocuments(retrievalCase.query, {
                meetingIds: [fixture.id],
                limit: 5,
            });

            const perMeetingHit = retrievalCase.expectedDocumentIds.some((id) =>
                perMeeting.some((hit) => hit.document.id === id),
            );
            const crossMeetingHit = retrievalCase.expectedDocumentIds.some((id) =>
                crossMeeting.some((hit) => hit.document.id === id),
            );

            if (perMeetingHit) perMeetingHits += 1;
            if (crossMeetingHit) crossMeetingHits += 1;

            if (!perMeetingHit || !crossMeetingHit) {
                failures.push({
                    metric: 'retrieval',
                    detail: `retrieval miss for "${retrievalCase.query}" (meeting=${perMeetingHit}, cross=${crossMeetingHit})`,
                });
            }
        }

        let citationFaithful = true;

        for (const qaCase of fixture.qa) {
            state.queryText = qaCase.question;

            const documents = await retrieveDocuments(fixture.id, qaCase.question, {
                limit: 5,
            });
            const answer = await generateRagAnswer({
                question: qaCase.question,
                documents,
            });

            if (qaCase.expectNoAnswer) {
                if (answer.state !== 'no-answer' || answer.citations.length > 0) {
                    citationFaithful = false;
                    failures.push({
                        metric: 'citation',
                        detail: `unexpected answer for "${qaCase.question}"`,
                    });
                }
                continue;
            }

            const markers = [...qaCase.answer.matchAll(/\[Source (\d+)\]/g)].map(
                (match) => Number(match[1]),
            );
            const unresolvedMarkers = markers.some(
                (index) => documents[index - 1] === undefined,
            );
            const citationIds = answer.citations.map((citation) => citation.documentId);
            const expectedIds = new Set(qaCase.expectedDocumentIds);
            const idsFaithful =
                answer.state === 'answered' &&
                !unresolvedMarkers &&
                new Set(citationIds).size === citationIds.length &&
                citationIds.every((id) => expectedIds.has(id)) &&
                qaCase.expectedDocumentIds.every((id) => citationIds.includes(id));

            const quotesFaithful = answer.citations.every((citation) => {
                const document = documents.find(
                    (hit) => hit.document.id === citation.documentId,
                );

                return (
                    !!document &&
                    document.document.content.includes(citation.quote) &&
                    fixture.transcript.toLowerCase().includes(citation.quote.toLowerCase())
                );
            });

            if (!idsFaithful || !quotesFaithful) {
                citationFaithful = false;
                failures.push({
                    metric: 'citation',
                    detail: `citation failure for "${qaCase.question}" (ids=${idsFaithful}, quotes=${quotesFaithful})`,
                });
            }
        }

        fixtureReports.push({
            id: fixture.id,
            classificationCorrect,
            routeCorrect,
            extraction: { truePositive, falsePositive, falseNegative },
            retrieval: {
                queries: retrievalQueries,
                perMeetingHits,
                crossMeetingHits,
            },
            citationFaithful,
            failures,
        });
    }

    const classificationCorrect = fixtureReports.filter(
        (fixture) => fixture.classificationCorrect,
    ).length;
    const routeCorrect = fixtureReports.filter((fixture) => fixture.routeCorrect).length;
    const truePositive = fixtureReports.reduce(
        (total, fixture) => total + fixture.extraction.truePositive,
        0,
    );
    const falsePositive = fixtureReports.reduce(
        (total, fixture) => total + fixture.extraction.falsePositive,
        0,
    );
    const falseNegative = fixtureReports.reduce(
        (total, fixture) => total + fixture.extraction.falseNegative,
        0,
    );
    const retrievalQueries = fixtureReports.reduce(
        (total, fixture) => total + fixture.retrieval.queries,
        0,
    );
    const perMeetingHits = fixtureReports.reduce(
        (total, fixture) => total + fixture.retrieval.perMeetingHits,
        0,
    );
    const crossMeetingHits = fixtureReports.reduce(
        (total, fixture) => total + fixture.retrieval.crossMeetingHits,
        0,
    );
    const citationFaithful = fixtureReports.filter(
        (fixture) => fixture.citationFaithful,
    ).length;

    const failures = fixtureReports.flatMap((fixture) =>
        fixture.failures.map((failure) => ({
            fixtureId: fixture.id,
            metric: failure.metric,
            detail: failure.detail,
        })),
    );

    const report = {
        version: 1,
        scope: {
            mode: 'offline-deterministic',
            fixtureCount: fixtures.length,
            description:
                'Pipeline regression baseline using canned model outputs and fake Qdrant data. Not a live-provider quality score.',
        },
        totals: {
            classification: {
                correct: classificationCorrect,
                total: fixtures.length,
                accuracy: round(classificationCorrect / fixtures.length),
            },
            route: {
                correct: routeCorrect,
                total: fixtures.length,
                accuracy: round(routeCorrect / fixtures.length),
            },
            extraction: {
                truePositive,
                falsePositive,
                falseNegative,
                precision: round(truePositive / (truePositive + falsePositive)),
                recall: round(truePositive / (truePositive + falseNegative)),
            },
            retrieval: {
                queries: retrievalQueries,
                perMeetingHitAt5: round(perMeetingHits / retrievalQueries),
                crossMeetingHitAt5: round(crossMeetingHits / retrievalQueries),
            },
            citation: {
                faithful: citationFaithful,
                total: fixtures.length,
                faithfulness: round(citationFaithful / fixtures.length),
            },
        },
        fixtures: fixtureReports,
        failures,
    };

    expect(report.fixtures).toHaveLength(fixtures.length);
    expect(report.failures.length).toBeGreaterThan(0);

    const outputDirectory = resolve(process.cwd(), 'documentation/eval');
    mkdirSync(outputDirectory, { recursive: true });
    writeFileSync(
        resolve(outputDirectory, 'baseline.json'),
        `${JSON.stringify(report, null, 2)}\n`,
        'utf8',
    );
    writeFileSync(
        resolve(outputDirectory, 'baseline.md'),
        formatMarkdown(report),
        'utf8',
    );
});
