import { IntelligenceStatus, prisma } from '@repo/db';
import { logger } from '@repo/logger';
import { chunkTranscript, replaceMeetingDocuments } from '@repo/rag';

import {
    buildRagDocuments,
    type MeetingIntelligencePayload,
} from './document-builder.js';
import { isUsableTranscript } from '../../utils/transcript.js';

export const indexMeetingForRag = async (meetingId: string): Promise<void> => {
    const [transcript, intelligence] = await Promise.all([
        prisma.transcript.findUnique({
            where: { meetingId },
            select: { content: true },
        }),
        prisma.meetingIntelligence.findUnique({
            where: { meetingId },
            select: { status: true, goal: true, payload: true },
        }),
    ]);

    const transcriptContent = transcript?.content;
    if (!isUsableTranscript(transcriptContent)) {
        throw new Error(
            `Cannot index meeting ${meetingId}: transcript is missing or unusable.`,
        );
    }

    if (intelligence?.status !== IntelligenceStatus.READY) {
        throw new Error(
            `Cannot index meeting ${meetingId}: intelligence is missing or not ready.`,
        );
    }

    const documents = [
        ...buildRagDocuments(meetingId, {
            classification: { goal: intelligence.goal ?? undefined },
            intelligence:
                intelligence.payload as MeetingIntelligencePayload['intelligence'],
        }),
        ...chunkTranscript(meetingId, transcriptContent as string),
    ];

    await replaceMeetingDocuments(meetingId, documents);

    logger.info(
        { meetingId, documentCount: documents.length },
        'Meeting indexed for RAG',
    );
};
