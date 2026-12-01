import type { TranscriptSegment } from './types.js';

const TIMESTAMP_PATTERN = /\[(\d{1,3}:\d{2}(?::\d{2}(?:\.\d+)?)?)\]/;
const SPEAKER_PATTERN = /\b(?:Speaker\s*\d+|SPEAKER[_\s-]?\d+)\b/i;

type ParsedTurn = Omit<TranscriptSegment, 'end'>;

const clockToSeconds = (clock: string): number => {
    const parts = clock.split(':').map((part) => Number(part));
    if (parts.some((part) => !Number.isFinite(part))) return 0;

    const [first, second, third] = parts;
    if (first === undefined || second === undefined) return 0;

    if (parts.length === 2) return first * 60 + second;
    if (parts.length === 3) {
        if (third === undefined) return 0;
        return first * 3600 + second * 60 + third;
    }
    return 0;
};

export const speakerNumber = (label?: string): number | null => {
    const digits = label?.match(/\d+/)?.[0];
    return digits ? Number(digits) : null;
};

export const nextSpeakerIndexAfter = (
    segments: TranscriptSegment[],
    startIndex: number,
): number => {
    let next = Math.max(1, startIndex);

    for (const segment of segments) {
        const index = speakerNumber(segment.speaker);
        if (index !== null && index >= next) {
            next = index + 1;
        }
    }

    return next;
};

export const normalizeSpeakerLabel = (label?: string): string | undefined => {
    if (!label) return undefined;

    const trimmed = label.trim().replace(/\s+/g, ' ');
    const digits = trimmed.match(/\d+/)?.[0];
    if (!digits) return trimmed;

    const index = Number(digits);
    const zeroBased = /^speaker_?0+$/i.test(trimmed.replace(/\s/g, ''));
    return `Speaker ${zeroBased && index === 0 ? 1 : index}`;
};

const turnText = (line: string): string =>
    line
        .replace(TIMESTAMP_PATTERN, '')
        .replace(SPEAKER_PATTERN, '')
        .replace(/^\s*:\s*/, '')
        .trim();

const estimatedDuration = (text: string): number => {
    const words = text.split(/\s+/).filter(Boolean).length;
    return Math.max(1, words * 0.4);
};

/**
 * Parse Gemini's timestamped speaker-turn transcript into provider-neutral
 * segments. The original text is left untouched for downstream display and
 * evidence matching; only the structured segments carry parsed timing.
 */
export const parseTimestampedTranscript = (
    text: string,
    audioSeconds?: number,
): TranscriptSegment[] => {
    const turns: ParsedTurn[] = [];
    let lastIndex = -1;

    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;

        const timestamp = line.match(TIMESTAMP_PATTERN)?.[1];
        const speaker = line.match(SPEAKER_PATTERN)?.[0];
        const startsTurn = Boolean(timestamp || speaker);

        if (!startsTurn && lastIndex >= 0) {
            const previous = turns[lastIndex];
            if (previous) previous.text = `${previous.text}\n${line}`.trim();
            continue;
        }

        const start = timestamp ? clockToSeconds(timestamp) : turns[lastIndex]?.start ?? 0;
        const content = turnText(line);
        if (!content) continue;

        turns.push({ start, text: content, speaker: normalizeSpeakerLabel(speaker) });
        lastIndex = turns.length - 1;
    }

    return turns.map((turn, index): TranscriptSegment => {
        const nextStart = turns[index + 1]?.start;
        const duration = estimatedDuration(turn.text);
        const fallbackEnd = audioSeconds && audioSeconds > turn.start
            ? Math.min(audioSeconds, turn.start + duration)
            : turn.start + duration;
        const end = Math.max(nextStart ?? fallbackEnd, turn.start + 0.001) || fallbackEnd;

        return {
            start: turn.start,
            end,
            text: turn.text,
            ...(turn.speaker ? { speaker: turn.speaker } : {}),
        };
    });
};
