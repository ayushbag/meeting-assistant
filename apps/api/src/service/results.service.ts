import {
    meetingIntelligenceRepository,
    meetingRepository,
    summaryRepository,
    transcriptRepository,
} from '@repo/db/repositories';
import { BadRequestException, NotFoundException } from '../utils/app-error.js';
import { isUsableTranscript } from '../utils/transcript.js';
import { auditDeniedMeetingAccess } from '../utils/audit.js';

const getOwnedMeeting = async (meetingId: string, userId: string) => {
    const meeting = await meetingRepository.findOwnedMeetingId(meetingId, userId);

    if (!meeting) {
        await auditDeniedMeetingAccess({ meetingId, userId, action: 'meeting.results' });
        throw new NotFoundException('Meeting not found');
    }

    return meeting;
};

const assertUsableTranscript = async (meetingId: string): Promise<void> => {
    const transcript = await transcriptRepository.findTranscriptContent(meetingId);

    if (!isUsableTranscript(transcript?.content)) {
        throw new BadRequestException(
            'Transcript is missing or unusable; derived results are unavailable.',
        );
    }
};

export const getTranscriptResultService = async (meetingId: string, userId: string) => {
    await getOwnedMeeting(meetingId, userId);

    const transcript = await transcriptRepository.findTranscriptResult(meetingId);

    if (!transcript) {
        throw new NotFoundException('Transcript not found');
    }

    if (!isUsableTranscript(transcript.content)) {
        throw new BadRequestException(
            'Transcript is missing or unusable; derived results are unavailable.',
        );
    }

    const segments = await transcriptRepository.findTranscriptSegments(meetingId);

    return { ...transcript, segments };
};

export const getSummaryResultService = async (meetingId: string, userId: string) => {
    await getOwnedMeeting(meetingId, userId);
    await assertUsableTranscript(meetingId);

    const summary = await summaryRepository.findSummaryResult(meetingId);

    if (!summary) {
        throw new NotFoundException('Summary not found');
    }

    return summary;
};

export const getIntelligenceResultService = async (meetingId: string, userId: string) => {
    await getOwnedMeeting(meetingId, userId);
    await assertUsableTranscript(meetingId);

    const intelligence = await meetingIntelligenceRepository.findIntelligenceResult(meetingId);

    if (!intelligence) {
        throw new NotFoundException('Intelligence not found');
    }

    return {
        meetingId: intelligence.meetingId,
        type: intelligence.meetingType,
        confidence: intelligence.confidence,
        status: intelligence.status,
        payload: intelligence.payload,
        promptVersion: intelligence.promptVersion,
        model: intelligence.model,
        error: intelligence.error,
        createdAt: intelligence.createdAt,
        updatedAt: intelligence.updatedAt,
    };
};
