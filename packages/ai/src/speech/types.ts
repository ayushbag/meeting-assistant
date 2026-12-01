export type SpeechToTextProviderType = 'gemini' | 'groq' | 'deepgram';

export interface SpeechToTextConfig {
    provider: SpeechToTextProviderType;
    apiKey?: string;
    model: string;
    language?: string;
    prompt?: string;
    maxFileBytes?: number;
}

export interface TranscribeRequestMetadata {
    meetingId?: string;
    correlationId?: string;
    requestId?: string;
    audioSeconds?: number;
    audioSha256?: string;
    promptSuffix?: string;
}

export interface TranscribeRequest {
    audioPath: string;
    mimeType: string;
    metadata?: TranscribeRequestMetadata;
}

export interface TranscriptSegment {
    start: number;
    end: number;
    text: string;
    speaker?: string;
}

export interface TranscribeResponse {
    text: string;
    provider?: string;
    model?: string;
    promptVersion?: string;
    segments?: TranscriptSegment[];
}

export interface SpeechToTextProvider {
    transcribe(request: TranscribeRequest): Promise<TranscribeResponse>;
}
