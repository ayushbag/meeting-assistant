import { IntelligenceStatus } from '@repo/db';
import { meetingIntelligenceRepository, transcriptRepository } from '@repo/db/repositories';
import { logger } from '@repo/logger';
import { chunkTranscript, replaceMeetingDocuments } from '@repo/rag';

import { buildRagDocuments, type MeetingIntelligencePayload } from './document-builder.js';
import { isUsableTranscript } from '../../utils/transcript.js';

export const indexMeetingForRag = async (meetingId: string): Promise<void> => {
    const [transcript, intelligence, segments] = await Promise.all([
        transcriptRepository.findTranscriptContent(meetingId),
        meetingIntelligenceRepository.findIntelligenceForIndexing(meetingId),
        transcriptRepository.findTranscriptSegments(meetingId),
    ]);

    const transcriptContent = transcript?.content;
    if (!isUsableTranscript(transcriptContent)) {
        throw new Error(`Cannot index meeting ${meetingId}: transcript is missing or unusable.`);
    }

    if (intelligence?.status !== IntelligenceStatus.READY) {
        throw new Error(`Cannot index meeting ${meetingId}: intelligence is missing or not ready.`);
    }

    const documents = [
        ...buildRagDocuments(meetingId, {
            classification: { goal: intelligence.goal ?? undefined },
            intelligence: intelligence.payload as MeetingIntelligencePayload['intelligence'],
        }),
        ...chunkTranscript(meetingId, transcriptContent as string, segments),
    ];

    await replaceMeetingDocuments(meetingId, documents);

    logger.info({ meetingId, documentCount: documents.length }, 'Meeting indexed for RAG');
};
