import { normalizeSpeakerLabel, type TranscriptSegment as SpeechSegment } from '@repo/ai';
import type {
    TranscriptSegmentRecord,
    TranscriptSegmentUpsert,
} from '@repo/db/repositories';

export const toStoredSegments = (
    segments: SpeechSegment[] = [],
): TranscriptSegmentUpsert[] =>
    segments.map((segment, index) => {
        const startMs = Math.max(0, Math.round(segment.start * 1000));
        const endMs = Math.max(startMs + 1, Math.round(segment.end * 1000));
        const speaker = segment.speaker ? normalizeSpeakerLabel(segment.speaker) : undefined;

        return {
            ordinal: index,
            startMs,
            endMs,
            text: segment.text,
            ...(speaker ? { speakerLabel: speaker, speakerId: speaker } : {}),
        };
    });

export const fromStoredSegments = (
    records: TranscriptSegmentRecord[],
): SpeechSegment[] =>
    records.map((record) => ({
        start: record.startMs / 1000,
        end: record.endMs / 1000,
        text: record.text,
        ...(record.speakerLabel ? { speaker: record.speakerLabel } : {}),
    }));
