import { env } from '../config/app.config.js';

/** Same transcript quality gate used by the worker and API. */
export const isUsableTranscript = (text?: string | null): boolean =>
    typeof text === 'string' && text.trim().length >= env.MIN_TRANSCRIPT_CHARS;
