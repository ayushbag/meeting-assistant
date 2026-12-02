import { createGeminiTextProvider } from './providers/gemini.provider.js';
import { createOpenRouterTextProvider } from './providers/openrouter.provider.js';
import { TextGenerationConfig, TextGenerationProvider } from './types.js';

export const createTextGenerationProvider = (
    config: TextGenerationConfig,
): TextGenerationProvider => {
    switch (config.provider) {
        case 'gemini':
            return createGeminiTextProvider(config);
        case 'openrouter':
            return createOpenRouterTextProvider(config);

        default:
            throw new Error(`Unsupported text generation provider: ${config.provider}`);
    }
};
