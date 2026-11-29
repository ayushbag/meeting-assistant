import { env } from '../config/app.config.js';
import { AiPipelineError } from './ai-error.service.js';

const formatMinutes = (seconds: number): string =>
    `${Math.round(seconds / 60)} minutes`;

/** Reject over-budget meetings before any provider call or quota spend. */
export const assertMeetingDurationWithinLimit = (durationSeconds: number): void => {
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return;

    if (durationSeconds > env.MAX_MEETING_DURATION_SECONDS) {
        throw new AiPipelineError(
            `Meeting duration ${formatMinutes(durationSeconds)} exceeds the ${formatMinutes(env.MAX_MEETING_DURATION_SECONDS)} limit; no speech provider was called.`,
            { code: 'MEETING_TOO_LONG', kind: 'permanent' },
        );
    }
};

export const assertAudioSizeWithinLimit = (sizeBytes: number): void => {
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return;

    if (sizeBytes > env.MAX_TRANSCRIPTION_AUDIO_BYTES) {
        throw new AiPipelineError(
            `Extracted audio is ${sizeBytes} bytes, above the ${env.MAX_TRANSCRIPTION_AUDIO_BYTES} byte transcription limit; no speech provider was called.`,
            { code: 'AUDIO_TOO_LARGE', kind: 'permanent' },
        );
    }
};
