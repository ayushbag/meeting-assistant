const defaults: Record<string, string> = {
    GEMINI_MODEL: 'eval-model',
    GEMINI_SPEECH_MODEL: 'eval-speech-model',
    GEMINI_EMBEDDING_MODEL: 'eval-embedding-model',
    QDRANT_URL: 'http://localhost:6333',
    QDRANT_COLLECTION: 'meetinglens-eval',
    RAG_SCORE_THRESHOLD: '0.35',
    RAG_TOP_K: '5',
};

for (const [key, value] of Object.entries(defaults)) {
    process.env[key] ??= value;
}
