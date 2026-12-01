import { describe, expect, test } from 'vitest';

import { buildRagDocuments } from '../apps/worker/src/services/rag/document-builder.js';

describe('buildRagDocuments', () => {
    test('indexes specialized meeting fields as citable meeting details', () => {
        const documents = buildRagDocuments('meeting-1', {
            classification: { goal: 'Plan the release' },
            intelligence: {
                keyTopics: ['release'],
                learningObjectives: ['Explain the rollback path.'],
                concepts: [
                    {
                        label: 'Rollback path',
                        detail: 'Restore the previous release.',
                        evidence: {
                            quote: 'Restore the previous release.',
                            segmentId: 'segment-1',
                            segmentOrdinal: 0,
                            startMs: 5000,
                            endMs: 9000,
                            speakerLabel: 'Speaker 1',
                        },
                    },
                ],
                ideas: [
                    {
                        label: 'Canary deploy',
                        category: 'delivery',
                    },
                ],
            },
        });

        const details = documents.filter((document) => document.sourceType === 'meeting_detail');

        expect(details).toHaveLength(3);
        expect(details.map((document) => document.id)).toEqual([
            'meeting-1:meeting_detail:0',
            'meeting-1:meeting_detail:1',
            'meeting-1:meeting_detail:2',
        ]);
        expect(details[0]).toMatchObject({
            content: 'Learning objective: Explain the rollback path.',
            metadata: { field: 'learningObjectives' },
        });
        expect(details[1]?.content).toContain('Concept: Rollback path');
        expect(details[1]?.content).toContain('Evidence: "Restore the previous release."');
        expect(details[1]?.metadata).toMatchObject({
            field: 'concepts',
            quote: 'Restore the previous release.',
            segmentId: 'segment-1',
            segmentOrdinal: 0,
            startMs: 5000,
            endMs: 9000,
            speakerLabel: 'Speaker 1',
        });
        expect(details[2]?.content).toContain('Category: delivery');
    });

    test('does not create meeting-detail documents for empty specialized fields', () => {
        const documents = buildRagDocuments('meeting-2', {
            intelligence: {
                keyTopics: ['general'],
                blockers: [],
                selectedIdeas: [],
            },
        });

        expect(documents.some((document) => document.sourceType === 'meeting_detail')).toBe(false);
    });
});
