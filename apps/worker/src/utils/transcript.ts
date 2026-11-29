import { env } from '../config/app.config.js';

/** Pure transcript quality gate shared by the pipeline, retries, and indexing. */
export const isUsableTranscript = (text?: string | null): boolean =>
    typeof text === 'string' && text.trim().length >= env.MIN_TRANSCRIPT_CHARS;
