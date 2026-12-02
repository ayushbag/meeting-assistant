import { AIProviderError, toAIProviderError } from '../../errors.js';
import {
    GenerateStructuredRequest,
    GenerateTextRequest,
    GenerateTextResponse,
    TextGenerationConfig,
    TextGenerationProvider,
} from '../types.js';

const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_TIMEOUT_MS = 120_000;
const STRUCTURED_RESPONSE_NAME = 'meetinglens_response';

interface OpenRouterMessage {
    role: 'user';
    content: string;
}

interface OpenRouterRequestBody {
    model: string;
    messages: OpenRouterMessage[];
    response_format?: {
        type: 'json_schema';
        json_schema: {
            name: string;
            strict: boolean;
            schema: object;
        };
    };
}

interface OpenRouterResponse {
    choices?: Array<{
        message?: {
            content?: string | Array<{ text?: string }>;
        };
    }>;
    error?: {
        message?: string;
    };
}

const endpointFor = (baseUrl: string): string =>
    `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

const textFromResponse = (payload: OpenRouterResponse): string => {
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content
            .map((part) => (typeof part.text === 'string' ? part.text : ''))
            .join('');
    }

    return '';
};

const responseError = (payload: OpenRouterResponse): string | null =>
    typeof payload.error?.message === 'string' ? payload.error.message : null;

const normalizeStructuredText = (text: string): string => {
    const trimmed = text.trim();
    const withoutFence = trimmed
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();
    const start = withoutFence.indexOf('{');
    const end = withoutFence.lastIndexOf('}');

    if (start >= 0 && end > start) {
        return withoutFence.slice(start, end + 1);
    }

    return withoutFence;
};

const post = async (
    config: TextGenerationConfig,
    body: OpenRouterRequestBody,
): Promise<OpenRouterResponse> => {
    if (!config.apiKey) {
        throw new AIProviderError({
            provider: 'openrouter',
            kind: 'permanent',
            message: 'OpenRouter API key is required',
        });
    }

    const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
        let response: Response;
        try {
            response = await fetch(endpointFor(config.baseUrl ?? DEFAULT_BASE_URL), {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${config.apiKey}`,
                    'Content-Type': 'application/json',
                    'X-Title': 'MeetingLens',
                },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
        } catch (error) {
            if (controller.signal.aborted) {
                throw new Error(`OpenRouter request timeout after ${timeoutMs}ms`, {
                    cause: error,
                });
            }
            throw error;
        }

        const raw = await response.text();
        let payload: OpenRouterResponse = {};

        if (raw) {
            try {
                payload = JSON.parse(raw) as OpenRouterResponse;
            } catch {
                if (!response.ok) {
                    throw Object.assign(
                        new Error(`OpenRouter request failed with status ${response.status}`),
                        { status: response.status },
                    );
                }
                throw new SyntaxError('OpenRouter returned an invalid JSON response');
            }
        }

        if (!response.ok) {
            const detail = responseError(payload) ?? `HTTP ${response.status}`;
            throw Object.assign(new Error(`OpenRouter request failed: ${detail}`), {
                status: response.status,
                retryAfter: response.headers.get('retry-after') ?? undefined,
                requestId: response.headers.get('x-request-id') ?? undefined,
            });
        }

        return payload;
    } catch (error) {
        throw toAIProviderError(error, 'openrouter');
    } finally {
        clearTimeout(timeout);
    }
};

export const createOpenRouterTextProvider = (
    config: TextGenerationConfig,
): TextGenerationProvider => ({
    async generateText(request: GenerateTextRequest): Promise<GenerateTextResponse> {
        const payload = await post(config, {
            model: config.model,
            messages: [{ role: 'user', content: request.prompt }],
        });

        return {
            text: textFromResponse(payload),
            provider: 'openrouter',
            model: config.model,
        };
    },

    async generateStructured(
        request: GenerateStructuredRequest,
    ): Promise<GenerateTextResponse> {
        const model = request.model ?? config.model;
        const payload = await post(config, {
            model,
            messages: [{ role: 'user', content: request.prompt }],
            response_format: {
                type: 'json_schema',
                json_schema: {
                    name: STRUCTURED_RESPONSE_NAME,
                    strict: false,
                    schema: request.jsonSchema,
                },
            },
        });

        return {
            text: normalizeStructuredText(textFromResponse(payload)),
            provider: 'openrouter',
            model,
        };
    },
});
