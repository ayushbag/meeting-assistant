import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import type { AudioChunk, AudioChunker, TranscribeRequest } from '@repo/ai';

import { getMediaMetadata } from '../media.service.js';

const execFileAsync = promisify(execFile);
const OVERLAP_SECONDS = 10;
const SAFETY_BYTES = 64 * 1024;
const BYTES_PER_SECOND = 16_000 * 1 * 2;
const MAX_CHUNK_SECONDS = 900;

const chunkWindowSeconds = (maxFileBytes: number): number => {
    const usable = Math.max(0, maxFileBytes - SAFETY_BYTES);
    return Math.max(60, Math.min(MAX_CHUNK_SECONDS, Math.floor(usable / BYTES_PER_SECOND) - OVERLAP_SECONDS));
};

export const createWorkerAudioChunker = (): AudioChunker => ({
    async chunk(request: TranscribeRequest, maxFileBytes: number): Promise<AudioChunk[]> {
        const metadata = await getMediaMetadata(request.audioPath);
        const duration = Number.isFinite(metadata.duration) ? metadata.duration : 0;
        if (duration <= 0) throw new Error('Cannot chunk audio with unknown duration');

        const directory = await mkdtemp(path.join(tmpdir(), 'meetinglens-chunks-'));
        const window = chunkWindowSeconds(maxFileBytes);
        const chunks: AudioChunk[] = [];
        let cursor = 0;

        while (cursor < duration) {
            const start = Math.max(0, cursor - (chunks.length === 0 ? 0 : OVERLAP_SECONDS));
            const requested = Math.min(window + (chunks.length === 0 ? 0 : OVERLAP_SECONDS), duration - start);
            const outputPath = path.join(directory, `chunk-${String(chunks.length).padStart(4, '0')}.wav`);

            await execFileAsync(
                'ffmpeg',
                [
                    '-y',
                    '-loglevel',
                    'error',
                    '-ss',
                    String(start),
                    '-i',
                    request.audioPath,
                    '-t',
                    String(requested),
                    '-vn',
                    '-ac',
                    '1',
                    '-ar',
                    '16000',
                    '-c:a',
                    'pcm_s16le',
                    outputPath,
                ],
                { maxBuffer: 10 * 1024 * 1024 },
            );

            const size = (await stat(outputPath)).size;
            if (size > maxFileBytes) {
                await rm(directory, { recursive: true, force: true });
                throw new Error(`Generated audio chunk is ${size} bytes, above the ${maxFileBytes}-byte provider limit`);
            }

            const chunkMetadata = await getMediaMetadata(outputPath);
            chunks.push({
                audioPath: outputPath,
                mimeType: 'audio/wav',
                audioSeconds: Number.isFinite(chunkMetadata.duration) ? chunkMetadata.duration : requested,
                startOffsetSeconds: start,
            });

            cursor += window;
        }

        if (chunks.length === 0) {
            await rm(directory, { recursive: true, force: true });
            throw new Error('Audio chunking produced no chunks');
        }

        return chunks;
    },

    async cleanup(chunks: AudioChunk[]): Promise<void> {
        const directories = new Set(chunks.map((chunk) => path.dirname(chunk.audioPath)));
        await Promise.all(
            [...directories].map((directory) => rm(directory, { recursive: true, force: true })),
        );
    },
});
