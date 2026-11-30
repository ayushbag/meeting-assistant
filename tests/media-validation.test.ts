import { describe, expect, test, vi } from 'vitest';

import {
    InvalidMediaError,
    MEDIA_VALIDATION_UNAVAILABLE_CODE,
    MediaMetadata,
    MediaValidationUnavailableError,
    checkMediaMetadata,
    parseProbeOutput,
    validateMediaFile,
} from '../packages/media/src/index.js';

const validMetadata: MediaMetadata = {
    duration: 4,
    size: 128_000,
    bitRate: 256_000,
    format: 'wav',
    audio: { codec: 'pcm_s16le', sampleRate: 16_000, channels: 1 },
};

const options = {
    maxDurationSeconds: 18_000,
    maxBytes: 500 * 1024 * 1024,
    timeoutMs: 12_000,
    decodeSeconds: 3,
};

describe('shared media validation', () => {
    test('parses ffprobe JSON into pipeline metadata', () => {
        const metadata = parseProbeOutput(
            JSON.stringify({
                streams: [
                    {
                        codec_type: 'audio',
                        codec_name: 'aac',
                        sample_rate: '48000',
                        channels: 2,
                    },
                    {
                        codec_type: 'video',
                        codec_name: 'h264',
                        width: 1280,
                        height: 720,
                        avg_frame_rate: '30/1',
                    },
                ],
                format: {
                    duration: '12.5',
                    size: '987654',
                    bit_rate: '640000',
                    format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
                },
            }),
        );

        expect(metadata.duration).toBe(12.5);
        expect(metadata.audio).toEqual({ codec: 'aac', sampleRate: 48_000, channels: 2 });
        expect(metadata.video?.fps).toBe(30);
    });

    test('validates and decodes decodable audio', async () => {
        const probe = vi.fn().mockResolvedValue(validMetadata);
        const decode = vi.fn().mockResolvedValue(undefined);

        const result = await validateMediaFile('sample.wav', { ...options, probe, decode });

        expect(result).toEqual(validMetadata);
        expect(probe).toHaveBeenCalledWith('sample.wav', 12_000);
        expect(decode).toHaveBeenCalledWith('sample.wav', { timeoutMs: 12_000, seconds: 3 });
    });

    test('rejects a file with no audio stream', () => {
        expect(() =>
            checkMediaMetadata({ ...validMetadata, audio: undefined }, options),
        ).toThrowError(InvalidMediaError);
    });

    test('rejects an unsupported audio codec', () => {
        expect(() =>
            checkMediaMetadata(
                { ...validMetadata, audio: { codec: 'unknown-codec', sampleRate: 8000, channels: 1 } },
                options,
            ),
        ).toThrowError(/not supported/);
    });

    test('rejects a non-positive duration', () => {
        expect(() => checkMediaMetadata({ ...validMetadata, duration: 0 }, options)).toThrowError(
            /positive duration/,
        );
    });

    test('propagates invalid probe results as terminal errors', async () => {
        const probe = vi.fn().mockRejectedValue(new InvalidMediaError('Invalid bytes', 'UNREADABLE_MEDIA'));
        const decode = vi.fn();

        await expect(
            validateMediaFile('random.mp3', { ...options, probe, decode }),
        ).rejects.toMatchObject({ code: 'INVALID_MEDIA', reason: 'UNREADABLE_MEDIA' });
        expect(decode).not.toHaveBeenCalled();
    });

    test('propagates unavailable tooling as an operational error', async () => {
        const probe = vi.fn().mockRejectedValue(
            new MediaValidationUnavailableError('ffprobe missing'),
        );

        await expect(
            validateMediaFile('sample.wav', { ...options, probe }),
        ).rejects.toMatchObject({ code: MEDIA_VALIDATION_UNAVAILABLE_CODE });
    });

    test('rejects an audio stream that cannot be decoded', async () => {
        const decode = vi.fn().mockRejectedValue(
            new InvalidMediaError('Decode failed', 'UNDECODABLE_AUDIO'),
        );

        await expect(
            validateMediaFile('broken.wav', {
                ...options,
                probe: vi.fn().mockResolvedValue(validMetadata),
                decode,
            }),
        ).rejects.toMatchObject({ code: 'INVALID_MEDIA', reason: 'UNDECODABLE_AUDIO' });
    });
});
