import { describe, expect, test } from 'vitest';

import {
    chatCitationHref,
    normalizeChatCitation,
} from '../apps/web/src/lib/citation-links.js';

const anchoredCitation = {
    documentId: 'doc-1',
    sourceType: 'important_moment',
    meetingId: 'meeting-1',
    quote: 'We ship Friday.',
    segmentId: 'segment-1',
    startMs: 5000,
    endMs: 9000,
    speakerLabel: 'Speaker 1',
};

describe('chat citation anchors', () => {
    test('normalizes anchors and links to the transcript moment', () => {
        const citation = normalizeChatCitation(anchoredCitation);

        expect(citation).toMatchObject({
            documentId: 'doc-1',
            sourceType: 'important_moment',
            segmentId: 'segment-1',
            startMs: 5000,
            endMs: 9000,
            speakerLabel: 'Speaker 1',
        });
        expect(citation ? chatCitationHref(citation) : null).toBe('#transcript-segment-1');
    });

    test('falls back to the intelligence anchor without a segment id', () => {
        const citation = normalizeChatCitation({
            ...anchoredCitation,
            segmentId: undefined,
        });

        expect(citation ? chatCitationHref(citation) : null).toBe(
            '#intelligence-important_moment',
        );
    });

    test('rejects unknown source types', () => {
        expect(normalizeChatCitation({ ...anchoredCitation, sourceType: 'unknown' })).toBeNull();
    });
});
