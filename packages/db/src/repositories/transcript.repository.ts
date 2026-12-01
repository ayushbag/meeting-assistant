import { prisma } from '../client.js';

export interface TranscriptSegmentRecord {
    id: string;
    ordinal: number;
    startMs: number;
    endMs: number;
    text: string;
    speakerLabel: string | null;
}

export interface TranscriptSegmentUpsert {
    ordinal: number;
    startMs: number;
    endMs: number;
    text: string;
    speakerLabel?: string;
    speakerId?: string;
}

const segmentSelection = {
    id: true,
    ordinal: true,
    startMs: true,
    endMs: true,
    text: true,
    speakerLabel: true,
} as const;

export const findTranscriptContent = (meetingId: string) =>
    prisma.transcript.findUnique({
        where: { meetingId },
        select: { content: true },
    });

export const findTranscriptResult = (meetingId: string) =>
    prisma.transcript.findUnique({
        where: { meetingId },
        select: {
            meetingId: true,
            content: true,
            createdAt: true,
            updatedAt: true,
        },
    });

export const findTranscriptSegments = async (
    meetingId: string,
): Promise<TranscriptSegmentRecord[]> => {
    const transcript = await prisma.transcript.findUnique({
        where: { meetingId },
        select: { segments: { select: segmentSelection, orderBy: { ordinal: 'asc' } } },
    });

    return transcript?.segments ?? [];
};

export const findTranscriptCache = (meetingId: string) =>
    prisma.transcript.findUnique({
        where: { meetingId },
        select: {
            id: true,
            content: true,
            provider: true,
            model: true,
            promptVersion: true,
            audioSha256: true,
            segments: { select: segmentSelection, orderBy: { ordinal: 'asc' } },
        },
    });

type TranscriptTransaction = Pick<
    typeof prisma,
    'transcript' | 'participant' | 'transcriptSegment'
>;

const replaceSegments = async (
    tx: TranscriptTransaction,
    transcriptId: string,
    meetingId: string,
    segments: TranscriptSegmentUpsert[],
): Promise<void> => {
    const speakerNames = new Map<string, string>();
    for (const segment of segments) {
        const label = segment.speakerLabel?.trim();
        if (!label) continue;

        const speakerId = segment.speakerId ?? label;
        speakerNames.set(speakerId, label);
    }

    const participantIds = new Map<string, string>();
    for (const [speakerId, name] of speakerNames) {
        const participant = await tx.participant.upsert({
            where: { meetingId_speakerId: { meetingId, speakerId } },
            create: { meetingId, name, speakerId },
            update: { name },
            select: { id: true },
        });
        participantIds.set(speakerId, participant.id);
    }

    await tx.transcriptSegment.deleteMany({ where: { transcriptId } });

    if (segments.length > 0) {
        await tx.transcriptSegment.createMany({
            data: segments.map((segment) => {
                const speakerKey = segment.speakerId ?? segment.speakerLabel?.trim();
                return {
                    transcriptId,
                    participantId: speakerKey ? participantIds.get(speakerKey) ?? null : null,
                    ordinal: segment.ordinal,
                    startMs: segment.startMs,
                    endMs: segment.endMs,
                    text: segment.text,
                    speakerLabel: segment.speakerLabel?.trim() || null,
                };
            }),
        });
    }
};

export const upsertTranscript = (
    meetingId: string,
    content: string,
    options: {
        provider?: string;
        model?: string;
        promptVersion?: string;
        audioSha256?: string;
        segments?: TranscriptSegmentUpsert[];
    },
) =>
    prisma.$transaction(async (tx) => {
        const transcript = await tx.transcript.upsert({
            where: { meetingId },
            create: {
                meetingId,
                content,
                provider: options.provider,
                model: options.model,
                promptVersion: options.promptVersion,
                audioSha256: options.audioSha256,
            },
            update: {
                content,
                provider: options.provider,
                model: options.model,
                promptVersion: options.promptVersion,
                audioSha256: options.audioSha256,
            },
        });

        if (options.segments) {
            await replaceSegments(tx, transcript.id, meetingId, options.segments);
        }

        return transcript;
    });
