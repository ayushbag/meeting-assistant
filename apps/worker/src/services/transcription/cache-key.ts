import { createHash } from 'node:crypto';

export interface SpeechCacheVersion {
    provider: string;
    model: string;
    promptVersion: string;
}

export interface CachedTranscriptVersion {
    provider?: string | null;
    model?: string | null;
    promptVersion?: string | null;
    audioSha256?: string | null;
}

export const buildTranscriptCacheKey = (
    audioSha256: string,
    version: SpeechCacheVersion,
): string =>
    createHash('sha256')
        .update(
            [
                audioSha256,
                version.provider,
                version.model,
                version.promptVersion,
            ].join('|'),
        )
        .digest('hex');

/** A cached row is reusable only when its audio and provider versions match. */
export const isTranscriptCacheCurrent = (
    audioSha256: string,
    cached: CachedTranscriptVersion,
    versions: SpeechCacheVersion[],
): boolean => {
    if (cached.audioSha256 !== audioSha256) return false;

    const cachedKey = buildTranscriptCacheKey(audioSha256, {
        provider: cached.provider ?? '',
        model: cached.model ?? '',
        promptVersion: cached.promptVersion ?? '',
    });

    return versions.some(
        (version) =>
            buildTranscriptCacheKey(audioSha256, version) === cachedKey,
    );
};
