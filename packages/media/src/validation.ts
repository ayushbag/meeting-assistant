import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const INVALID_MEDIA_CODE = 'INVALID_MEDIA';
export const MEDIA_VALIDATION_UNAVAILABLE_CODE = 'MEDIA_VALIDATION_UNAVAILABLE';

export const SUPPORTED_AUDIO_CODECS = [
    'aac',
    'ac3',
    'alac',
    'dts',
    'eac3',
    'flac',
    'mp3',
    'opus',
    'pcm_f32le',
    'pcm_s16le',
    'pcm_s24le',
    'truehd',
    'vorbis',
    'wmav2',
] as const;

export type InvalidMediaReason =
    | 'UNREADABLE_MEDIA'
    | 'INVALID_DURATION'
    | 'DURATION_TOO_LONG'
    | 'FILE_TOO_LARGE'
    | 'NO_AUDIO_STREAM'
    | 'INVALID_AUDIO_STREAM'
    | 'UNSUPPORTED_CODEC'
    | 'UNDECODABLE_AUDIO';

export class InvalidMediaError extends Error {
    readonly code = INVALID_MEDIA_CODE;
    readonly reason: InvalidMediaReason;

    constructor(message: string, reason: InvalidMediaReason) {
        super(message);
        this.name = 'InvalidMediaError';
        this.reason = reason;
    }
}

export class MediaValidationUnavailableError extends Error {
    readonly code = MEDIA_VALIDATION_UNAVAILABLE_CODE;

    constructor(message: string) {
        super(message);
        this.name = 'MediaValidationUnavailableError';
    }
}

export type MediaMetadata = {
    duration: number;
    size: number;
    bitRate: number;
    format: string;
    video?: {
        codec: string;
        width: number;
        height: number;
        fps: number;
    };
    audio?: {
        codec: string;
        sampleRate: number;
        channels: number;
    };
};

export type MediaProbe = (filePath: string, timeoutMs: number) => Promise<MediaMetadata>;
export type DecodeProbe = (
    filePath: string,
    options: { timeoutMs: number; seconds: number },
) => Promise<void>;

export type MediaValidationOptions = {
    maxDurationSeconds: number;
    maxBytes?: number;
    timeoutMs?: number;
    decodeSeconds?: number;
    supportedCodecs?: readonly string[];
    probe?: MediaProbe;
    decode?: DecodeProbe;
};

type ProbeStream = {
    codec_type?: string;
    codec_name?: string;
    sample_rate?: string | number;
    channels?: number;
    width?: number;
    height?: number;
    avg_frame_rate?: string;
};

type ProbeFormat = {
    duration?: string | number;
    size?: string | number;
    bit_rate?: string | number;
    format_name?: string;
};

const record = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};

const parseFrameRate = (value: unknown): number => {
    const parts = String(value ?? '0/1')
        .split('/')
        .map((part) => Number(part));
    const numerator = parts[0] ?? 0;
    const denominator = parts[1] ?? 0;

    return Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0
        ? numerator / denominator
        : 0;
};

const isUnavailableFailure = (error: unknown): boolean => {
    const code = (error as NodeJS.ErrnoException).code;
    const killed = (error as { killed?: boolean }).killed === true;

    return code === 'ENOENT' || code === 'EACCES' || killed;
};

/** Parses ffprobe JSON into the metadata shape used by the processing pipeline. */
export const parseProbeOutput = (stdout: string): MediaMetadata => {
    let parsed: Record<string, unknown>;

    try {
        parsed = record(JSON.parse(stdout));
    } catch {
        throw new InvalidMediaError('The file could not be inspected as media.', 'UNREADABLE_MEDIA');
    }

    const streams = Array.isArray(parsed.streams) ? parsed.streams.map(record) : [];
    const format = record(parsed.format);
    const audioStream = streams.find((stream) => stream.codec_type === 'audio');
    const videoStream = streams.find((stream) => stream.codec_type === 'video');

    return {
        duration: Number(format.duration ?? 0),
        size: Number(format.size ?? 0),
        bitRate: Number(format.bit_rate ?? 0),
        format: String(format.format_name ?? 'unknown'),
        video: videoStream
            ? {
                  codec: String(videoStream.codec_name ?? 'unknown'),
                  width: Number(videoStream.width ?? 0),
                  height: Number(videoStream.height ?? 0),
                  fps: parseFrameRate(videoStream.avg_frame_rate),
              }
            : undefined,
        audio: audioStream
            ? {
                  codec: String(audioStream.codec_name ?? 'unknown'),
                  sampleRate: Number((audioStream as ProbeStream).sample_rate ?? 0),
                  channels: Number((audioStream as ProbeStream).channels ?? 0),
              }
            : undefined,
    };
};

/** Default ffprobe implementation. */
export const probeMediaFile: MediaProbe = async (filePath, timeoutMs) => {
    try {
        const { stdout } = await execFileAsync(
            'ffprobe',
            ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
            { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 },
        );

        return parseProbeOutput(stdout);
    } catch (error) {
        if (isUnavailableFailure(error)) {
            throw new MediaValidationUnavailableError(
                'Media inspection is unavailable on this host.',
            );
        }

        throw new InvalidMediaError(
            'The file is not a valid audio or video recording.',
            'UNREADABLE_MEDIA',
        );
    }
};

/** Default bounded ffmpeg decode check for the first audio stream. */
export const decodeAudioProbe: DecodeProbe = async (filePath, { timeoutMs, seconds }) => {
    try {
        await execFileAsync(
            'ffmpeg',
            [
                '-v',
                'error',
                '-i',
                filePath,
                '-t',
                String(seconds),
                '-map',
                '0:a:0',
                '-f',
                'null',
                '-',
            ],
            { timeout: timeoutMs, maxBuffer: 1024 * 1024 },
        );
    } catch (error) {
        if (isUnavailableFailure(error)) {
            throw new MediaValidationUnavailableError(
                'Media decoding is unavailable on this host.',
            );
        }

        throw new InvalidMediaError(
            'The audio stream in this recording could not be decoded.',
            'UNDECODABLE_AUDIO',
        );
    }
};

/** Validate already-parsed metadata before spending time on a decode probe. */
export const checkMediaMetadata = (
    metadata: MediaMetadata,
    options: Pick<MediaValidationOptions, 'maxDurationSeconds' | 'maxBytes' | 'supportedCodecs'>,
): void => {
    if (!Number.isFinite(metadata.duration) || metadata.duration <= 0) {
        throw new InvalidMediaError(
            'The recording has no positive duration.',
            'INVALID_DURATION',
        );
    }

    if (metadata.duration > options.maxDurationSeconds) {
        throw new InvalidMediaError(
            `The recording is longer than the allowed ${options.maxDurationSeconds} seconds.`,
            'DURATION_TOO_LONG',
        );
    }

    if (options.maxBytes !== undefined && metadata.size > options.maxBytes) {
        throw new InvalidMediaError(
            `The recording exceeds the maximum size of ${options.maxBytes} bytes.`,
            'FILE_TOO_LARGE',
        );
    }

    if (!metadata.audio) {
        throw new InvalidMediaError(
            'The recording does not contain an audio stream.',
            'NO_AUDIO_STREAM',
        );
    }

    const codec = metadata.audio.codec.toLowerCase();
    const supported = options.supportedCodecs ?? SUPPORTED_AUDIO_CODECS;

    if (!supported.some((value) => value.toLowerCase() === codec)) {
        throw new InvalidMediaError(
            `The audio codec "${metadata.audio.codec}" is not supported.`,
            'UNSUPPORTED_CODEC',
        );
    }

    if (
        !Number.isFinite(metadata.audio.sampleRate) ||
        metadata.audio.sampleRate <= 0 ||
        !Number.isFinite(metadata.audio.channels) ||
        metadata.audio.channels <= 0
    ) {
        throw new InvalidMediaError(
            'The audio stream metadata is incomplete.',
            'INVALID_AUDIO_STREAM',
        );
    }
};

/**
 * Probe, validate, and briefly decode a media file. Invalid bytes and missing
 * audio are terminal; missing tooling or a timed-out probe is operational.
 */
export const validateMediaFile = async (
    filePath: string,
    options: MediaValidationOptions,
): Promise<MediaMetadata> => {
    const timeoutMs = options.timeoutMs ?? 30_000;
    const decodeSeconds = options.decodeSeconds ?? 3;
    const probe = options.probe ?? probeMediaFile;
    const decode = options.decode ?? decodeAudioProbe;

    const metadata = await probe(filePath, timeoutMs);
    checkMediaMetadata(metadata, options);
    await decode(filePath, { timeoutMs, seconds: decodeSeconds });

    return metadata;
};
