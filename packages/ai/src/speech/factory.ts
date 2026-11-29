import { createGeminiSpeechProvider } from './providers/gemini.provider.js';
import { createGroqSpeechProvider } from './providers/groq.provider.js';
import { SpeechToTextConfig, SpeechToTextProvider } from './types.js';

export const createSpeechToTextProvider = (
    config: SpeechToTextConfig,
): SpeechToTextProvider => {
    switch (config.provider) {
        case 'gemini':
            return createGeminiSpeechProvider(config);
        case 'groq':
            return createGroqSpeechProvider(config);
        default:
            throw new Error(`Unsupported speech-to-text provider: ${config.provider}`);
    }
};
