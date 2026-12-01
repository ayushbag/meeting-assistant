import type { CommonIntelligence } from './schemas/common.js';
import type { TranscriptSegment } from './segmenter.js';

export interface EvidenceTimeSegment {
    id: string;
    ordinal: number;
    startMs: number;
    endMs: number;
    text: string;
    speakerLabel?: string | null;
}

const ANCHOR_FIELDS = [
    'segmentId',
    'segmentOrdinal',
    'startMs',
    'endMs',
    'speakerLabel',
] as const;

const normalizeText = (text: string): string => {
    return text
        .toLowerCase()
        .replace(/['’]/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
};

const findSourceSegment = (
    quote: string,
    segments: TranscriptSegment[],
): number | null => {
    const normalizedQuote = normalizeText(quote);

    return (
        segments.find((segment) =>
            normalizeText(segment.text).includes(normalizedQuote),
        )?.index ?? null
    );
};

const findTimeSegment = (
    quote: string,
    segments: EvidenceTimeSegment[],
): EvidenceTimeSegment | null => {
    const normalizedQuote = normalizeText(quote);

    return (
        segments.find((segment) =>
            normalizeText(segment.text).includes(normalizedQuote),
        ) ?? null
    );
};

const clearAnchor = (evidence: Record<string, unknown>): void => {
    for (const field of ANCHOR_FIELDS) {
        delete evidence[field];
    }
};

const verifyEvidenceRecursive = (
    value: unknown,
    segments: TranscriptSegment[],
    timeSegments: EvidenceTimeSegment[],
): void => {
    if (!value || typeof value !== 'object') {
        return;
    }

    if (Array.isArray(value)) {
        for (const item of value) {
            verifyEvidenceRecursive(item, segments, timeSegments);
        }
        return;
    }

    const object = value as Record<string, unknown>;

    if (
        object.evidence &&
        typeof object.evidence === 'object' &&
        !Array.isArray(object.evidence)
    ) {
        const evidence = object.evidence as Record<string, unknown>;

        if (typeof evidence.quote === 'string') {
            const sourceSegment = findSourceSegment(evidence.quote, segments);
            const timeSegment = findTimeSegment(evidence.quote, timeSegments);

            if (sourceSegment === null) {
                evidence.verified = false;
                delete evidence.sourceSegment;
                clearAnchor(evidence);
            } else {
                evidence.sourceSegment = sourceSegment;
                evidence.verified = true;

                if (timeSegment) {
                    evidence.segmentId = timeSegment.id;
                    evidence.segmentOrdinal = timeSegment.ordinal;
                    evidence.startMs = timeSegment.startMs;
                    evidence.endMs = timeSegment.endMs;
                    if (timeSegment.speakerLabel) {
                        evidence.speakerLabel = timeSegment.speakerLabel;
                    } else {
                        delete evidence.speakerLabel;
                    }
                } else {
                    clearAnchor(evidence);
                }
            }
        }
    }

    for (const child of Object.values(object)) {
        verifyEvidenceRecursive(child, segments, timeSegments);
    }
};

export const verifyEvidence = <T extends CommonIntelligence>(
    intelligence: T,
    segments: TranscriptSegment[],
    timeSegments: EvidenceTimeSegment[] = [],
): T => {
    verifyEvidenceRecursive(intelligence, segments, timeSegments);

    return intelligence;
};
