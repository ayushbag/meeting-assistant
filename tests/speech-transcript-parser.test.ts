import assert from 'node:assert/strict';

import { test } from 'vitest';

import {
    nextSpeakerIndexAfter,
    normalizeSpeakerLabel,
    parseTimestampedTranscript,
} from '../packages/ai/src/speech/transcript-parser.js';

const twoSpeakerTranscript = `
[00:00] Speaker 1: Namaste, aap kaise hain?
[00:05] Speaker 2: Main theek hoon.
[00:09] Speaker 1: Great, let's begin.
`.trim();

test('parses a two-speaker transcript into timestamped segments', () => {
    const segments = parseTimestampedTranscript(twoSpeakerTranscript, 12);

    assert.deepEqual(
        segments.map(({ start, end, text, speaker }) => ({ start, end, text, speaker })),
        [
            {
                start: 0,
                end: 5,
                text: 'Namaste, aap kaise hain?',
                speaker: 'Speaker 1',
            },
            {
                start: 5,
                end: 9,
                text: 'Main theek hoon.',
                speaker: 'Speaker 2',
            },
            {
                start: 9,
                end: 10.2,
                text: "Great, let's begin.",
                speaker: 'Speaker 1',
            },
        ],
    );
});

test('accepts speaker-first lines, continuation lines, and zero-based labels', () => {
    const text = `
Speaker 1: [00:02] Hello
and welcome
SPEAKER_00: [00:06] Hi there
`.trim();

    const segments = parseTimestampedTranscript(text, 10);

    assert.equal(segments.length, 2);
    assert.equal(segments[0]?.start, 2);
    assert.equal(segments[0]?.speaker, 'Speaker 1');
    assert.equal(segments[0]?.text, 'Hello\nand welcome');
    assert.equal(segments[1]?.start, 6);
    assert.equal(segments[1]?.speaker, 'Speaker 1');
    assert.equal(segments[1]?.text, 'Hi there');
    assert.equal(normalizeSpeakerLabel('Speaker_00'), 'Speaker 1');
    assert.equal(normalizeSpeakerLabel('Speaker 0'), 'Speaker 1');
});

test('tracks the next global speaker index across chunks', () => {
    const firstChunk = parseTimestampedTranscript(
        '[00:00] Speaker 1: Hello\n[00:03] Speaker 2: Hi',
        6,
    );
    const nextIndex = nextSpeakerIndexAfter(firstChunk, 1);

    assert.equal(nextIndex, 3);
    assert.equal(nextSpeakerIndexAfter([{ start: 0, end: 1, text: 'Restart', speaker: 'Speaker 1' }], nextIndex), 3);
});
