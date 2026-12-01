import assert from 'node:assert/strict';

import { test } from 'vitest';

import {
    fromStoredSegments,
    toStoredSegments,
} from '../apps/worker/src/services/transcription/segments.js';

const twoSpeakerSegments = [
    { start: 0, end: 5, text: 'Namaste, aap kaise hain?', speaker: 'Speaker 1' },
    { start: 5.25, end: 9, text: 'Main theek hoon.', speaker: 'SPEAKER_00' },
];

test('converts speech segments to normalized millisecond rows', () => {
    assert.deepEqual(toStoredSegments(twoSpeakerSegments), [
        {
            ordinal: 0,
            startMs: 0,
            endMs: 5000,
            text: 'Namaste, aap kaise hain?',
            speakerLabel: 'Speaker 1',
            speakerId: 'Speaker 1',
        },
        {
            ordinal: 1,
            startMs: 5250,
            endMs: 9000,
            text: 'Main theek hoon.',
            speakerLabel: 'Speaker 1',
            speakerId: 'Speaker 1',
        },
    ]);
});

test('round-trips stored segments back to provider-neutral seconds', () => {
    const stored = toStoredSegments(twoSpeakerSegments).map((segment, index) => ({
        ...segment,
        id: `segment-${index}`,
        speakerLabel: segment.speakerLabel ?? null,
    }));
    const restored = fromStoredSegments(stored);

    assert.equal(restored[0]?.start, 0);
    assert.equal(restored[0]?.end, 5);
    assert.equal(restored[0]?.speaker, 'Speaker 1');
    assert.equal(restored[1]?.start, 5.25);
    assert.equal(restored[1]?.speaker, 'Speaker 1');
});

test('keeps zero-length provider segments usable', () => {
    const [segment] = toStoredSegments([{ start: 2, end: 2, text: 'Hello' }]);

    assert.equal(segment?.startMs, 2000);
    assert.equal(segment?.endMs, 2001);
    assert.equal(segment?.speakerLabel, undefined);
});
