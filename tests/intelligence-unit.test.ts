import { expect, test } from 'vitest';

import { verifyEvidence } from '../apps/worker/src/services/intelligence/evidence.js';
import { dedupeIntelligence, type SegmentIntelligence } from '../apps/worker/src/services/intelligence/merger.js';
import type { CommonIntelligence } from '../apps/worker/src/services/intelligence/schemas/common.js';
import { segmentTranscript } from '../apps/worker/src/services/intelligence/segmenter.js';

const emptyIntelligence = (): CommonIntelligence => ({
    keyTopics: [],
    participants: [],
    importantMoments: [],
    openQuestions: [],
    outcomes: [],
    actionItems: [],
});

test('segmentTranscript returns no segments for empty input', () => {
    expect(segmentTranscript('   \n  ')).toEqual([]);
});

test('segmentTranscript rejects invalid budgets', () => {
    expect(() => segmentTranscript('text', 0)).toThrow('maxChars');
    expect(() => segmentTranscript('text', 100, { overlapChars: -1 })).toThrow(
        'overlapChars',
    );
});

test('segmentTranscript keeps lines below the budget in one segment', () => {
    const segments = segmentTranscript('line one\nline two', 40);

    expect(segments).toHaveLength(1);
    expect(segments[0]).toEqual({ index: 1, text: 'line one\nline two' });
});

test('segmentTranscript splits lines that exceed the budget', () => {
    const segments = segmentTranscript('a'.repeat(100), 40, {
        maxTokens: 10,
        overlapChars: 8,
    });

    expect(segments.length).toBeGreaterThan(1);
    expect(segments[0]?.text).toHaveLength(40);
    expect(segments.every((segment) => segment.text.length <= 40)).toBe(true);
    expect(segments.map((segment) => segment.index)).toEqual(
        segments.map((_, index) => index + 1),
    );
});

test('verifyEvidence marks verbatim quotes as verified with a source segment', () => {
    const intelligence = {
        ...emptyIntelligence(),
        actionItems: [
            {
                task: 'Ship the release',
                evidence: { quote: 'We will ship Friday' },
            },
        ],
    } as CommonIntelligence;

    const verified = verifyEvidence(intelligence, [
        { index: 2, text: 'Agreed: we will ship Friday.' },
    ]);

    expect(verified.actionItems[0]?.evidence).toMatchObject({
        quote: 'We will ship Friday',
        verified: true,
        sourceSegment: 2,
    });
});

test('verifyEvidence clears sourceSegment for unmatched quotes', () => {
    const intelligence = {
        ...emptyIntelligence(),
        outcomes: [
            {
                summary: 'Not in transcript',
                evidence: { quote: 'missing quote', sourceSegment: 9, verified: true },
            },
        ],
    } as unknown as CommonIntelligence;

    const verified = verifyEvidence(intelligence, [
        { index: 1, text: 'Nothing relevant here.' },
    ]);

    const evidence = (
        verified.outcomes as Array<{
            evidence?: { verified?: boolean; sourceSegment?: number };
        }>
    )[0]?.evidence;

    expect(evidence?.verified).toBe(false);
    expect(evidence?.sourceSegment).toBeUndefined();
});

test('verifyEvidence attaches a verified transcript time anchor', () => {
    const intelligence = {
        ...emptyIntelligence(),
        outcomes: [
            {
                summary: 'Release approved',
                evidence: { quote: 'Ship it', sourceSegment: 9, verified: true },
            },
        ],
    } as unknown as CommonIntelligence;

    const verified = verifyEvidence(
        intelligence,
        [{ index: 1, text: 'Ship it' }],
        [
            {
                id: 'segment-1',
                ordinal: 0,
                startMs: 5000,
                endMs: 9000,
                text: 'Ship it',
                speakerLabel: 'Speaker 1',
            },
        ],
    );

    const evidence = (
        verified.outcomes as Array<{
            evidence?: {
                verified?: boolean;
                sourceSegment?: number;
                segmentId?: string;
                segmentOrdinal?: number;
                startMs?: number;
                endMs?: number;
                speakerLabel?: string;
            };
        }>
    )[0]?.evidence;

    expect(evidence).toMatchObject({
        verified: true,
        sourceSegment: 1,
        segmentId: 'segment-1',
        segmentOrdinal: 0,
        startMs: 5000,
        endMs: 9000,
        speakerLabel: 'Speaker 1',
    });
});

test('dedupeIntelligence keeps the verified copy of duplicate action items', () => {
    const base = emptyIntelligence();
    const results = [
        {
            segmentIndex: 1,
            intelligence: {
                ...base,
                actionItems: [
                    {
                        task: 'Ship the release',
                        owner: 'Alice',
                        deadline: 'Friday',
                        evidence: { quote: 'Ship it', verified: false },
                    },
                    {
                        task: 'ship   the release',
                        owner: 'alice',
                        deadline: 'friday',
                        evidence: { quote: 'Ship it', verified: true },
                    },
                ],
            },
        },
    ] as unknown as SegmentIntelligence[];

    const deduped = dedupeIntelligence(results);

    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.intelligence.actionItems).toHaveLength(1);
    expect(deduped[0]?.intelligence.actionItems[0]?.evidence?.verified).toBe(true);
});
