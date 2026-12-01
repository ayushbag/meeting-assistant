import { QdrantClient } from '@qdrant/js-client-rest';

import { qdrantConfig } from './config.js';

export const qdrantClient = new QdrantClient({
    url: qdrantConfig.url,
});

let collectionReady: Promise<void> | null = null;
let searchIndexesReady: Promise<void> | null = null;

const PAYLOAD_INDEXES = [
    { field: 'meetingId', schema: 'keyword' as const },
    {
        field: 'content',
        schema: {
            type: 'text' as const,
            tokenizer: 'word' as const,
            phrase_matching: true,
        },
    },
];

async function ensurePayloadIndexes(): Promise<void> {
    for (const index of PAYLOAD_INDEXES) {
        const info = await qdrantClient.getCollection(qdrantConfig.collection);
        if (info.payload_schema[index.field]) continue;

        try {
            await qdrantClient.createPayloadIndex(qdrantConfig.collection, {
                field_name: index.field,
                field_schema: index.schema,
                wait: true,
            });
        } catch (error) {
            // Another worker may have created the index between the read and write.
            const infoAfterRace = await qdrantClient
                .getCollection(qdrantConfig.collection)
                .catch(() => null);

            if (!infoAfterRace?.payload_schema[index.field]) {
                throw error;
            }
        }
    }
}

async function createCollectionIfMissing(): Promise<void> {
    const exists = await qdrantClient.collectionExists(qdrantConfig.collection);

    if (exists.exists) {
        return;
    }

    try {
        await qdrantClient.createCollection(qdrantConfig.collection, {
            vectors: {
                size: qdrantConfig.vectorSize,
                distance: 'Cosine',
            },
        });
    } catch (error) {
        // Another worker may have created it between the check and create call.
        const existsAfterRace = await qdrantClient
            .collectionExists(qdrantConfig.collection)
            .catch(() => ({ exists: false }));

        if (!existsAfterRace.exists) {
            throw error;
        }
    }
}

/** Index setup is cached for the process so searches do not repeat metadata calls. */
export function ensureQdrantSearchIndexes(): Promise<void> {
    if (!searchIndexesReady) {
        searchIndexesReady = ensurePayloadIndexes().catch((error) => {
            searchIndexesReady = null;
            throw error;
        });
    }

    return searchIndexesReady;
}

export function ensureQdrantCollection(): Promise<void> {
    if (!collectionReady) {
        collectionReady = createCollectionIfMissing()
            .then(ensureQdrantSearchIndexes)
            .finally(() => {
                collectionReady = null;
            });
    }

    return collectionReady;
}

/** Verify Qdrant is reachable and the configured collection can be queried. */
export async function checkQdrantHealth(): Promise<void> {
    await qdrantClient.collectionExists(qdrantConfig.collection);
}
