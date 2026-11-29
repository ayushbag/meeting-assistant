import assert from 'node:assert/strict';
import { test } from 'vitest';

import { parseTranscript } from '../apps/web/src/lib/transcript.ts';

test('parses timestamp-first speaker turns', () => {
    const turns = parseTranscript(
        '[00:05] Speaker 1: Hello.\n[00:08] Speaker 2: Hi there.',
    );

    assert.equal(turns.length, 2);
    assert.deepEqual(
        turns.map(({ timestamp, speaker, text }) => ({ timestamp, speaker, text })),
        [
            { timestamp: '[00:05]', speaker: 'Speaker 1', text: 'Hello.' },
            { timestamp: '[00:08]', speaker: 'Speaker 2', text: 'Hi there.' },
        ],
    );
});

test('parses speaker-first inline turns on a single line', () => {
    const turns = parseTranscript(
        'Speaker 1: [00:05] Hello. Speaker 2: [00:08] Hi there. Speaker 1: [00:12] Good.',
    );

    assert.deepEqual(
        turns.map(({ timestamp, speaker, text }) => ({ timestamp, speaker, text })),
        [
            { timestamp: '[00:05]', speaker: 'Speaker 1', text: 'Hello.' },
            { timestamp: '[00:08]', speaker: 'Speaker 2', text: 'Hi there.' },
            { timestamp: '[00:12]', speaker: 'Speaker 1', text: 'Good.' },
        ],
    );
});

test('keeps continuation lines with the preceding speaker turn', () => {
    const turns = parseTranscript(
        'Speaker 1: [00:05] Hello.\nThis is a continuation.\nSpeaker 2: [00:08] Hi.',
    );

    assert.equal(turns.length, 2);
    assert.equal(turns[0]?.text, 'Hello. This is a continuation.');
    assert.equal(turns[1]?.text, 'Hi.');
});

test('normalizes underscored provider speaker labels', () => {
    const turns = parseTranscript(
        '[00:00] SPEAKER_00: First line.\n[00:04] SPEAKER_01: Second line.',
    );

    assert.deepEqual(
        turns.map((turn) => turn.speaker),
        ['Speaker 0', 'Speaker 1'],
    );
});

test('falls back to plain lines when no speaker markers exist', () => {
    const turns = parseTranscript('Plain transcript line.\nAnother line.');

    assert.deepEqual(
        turns.map((turn) => turn.text),
        ['Plain transcript line.', 'Another line.'],
    );
});
