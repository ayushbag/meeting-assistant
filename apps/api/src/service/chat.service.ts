import { ChatRole, IntelligenceStatus, MeetingStatus, Prisma } from '@repo/db';
import {
    chatMessageRepository,
    meetingIntelligenceRepository,
    meetingRepository,
    transcriptRepository,
} from '@repo/db/repositories';
import {
    generateRagAnswer,
    retrieveDocuments,
    type RagAnswerResponse,
    type RagConversationTurn,
} from '@repo/rag';

import { BadRequestException, NotFoundException } from '../utils/app-error.js';
import { isUsableTranscript } from '../utils/transcript.js';
import { auditDeniedMeetingAccess } from '../utils/audit.js';

const HISTORY_TURN_LIMIT = 8;
const HISTORY_TOKEN_BUDGET = 2000;
const CHARS_PER_TOKEN = 4;

const estimateTokens = (text: string) => Math.ceil(text.length / CHARS_PER_TOKEN);

const findOwnedMeeting = async (meetingId: string, userId: string) => {
    const meeting = await meetingRepository.findOwnedMeetingForChat(meetingId, userId);

    if (!meeting) {
        await auditDeniedMeetingAccess({ meetingId, userId, action: 'meeting.chat' });
        throw new NotFoundException('Meeting not found');
    }

    return meeting;
};

const loadRecentTurns = async (meetingId: string): Promise<RagConversationTurn[]> => {
    const messages = await chatMessageRepository.findRecentChatTurns(meetingId, HISTORY_TURN_LIMIT);

    const selected: typeof messages = [];
    let usedTokens = 0;

    for (const message of messages) {
        const tokens = estimateTokens(message.message);

        if (selected.length > 0 && usedTokens + tokens > HISTORY_TOKEN_BUDGET) {
            break;
        }

        selected.push(message);
        usedTokens += tokens;
    }

    return selected.reverse().map((message) => ({
        role: message.role === ChatRole.USER ? ('user' as const) : ('assistant' as const),
        content: message.message,
    }));
};

export const getChatMessagesService = async (meetingId: string, userId: string) => {
    await findOwnedMeeting(meetingId, userId);

    return chatMessageRepository.findChatHistory(meetingId);
};

export const askMeetingQuestionService = async (
    meetingId: string,
    userId: string,
    question: string,
): Promise<{
    userMessage: { id: string };
    assistantMessage: { id: string };
    answer: RagAnswerResponse;
}> => {
    if (!question.trim()) {
        throw new BadRequestException('Question cannot be empty');
    }

    const meeting = await findOwnedMeeting(meetingId, userId);
    if (meeting.status !== MeetingStatus.COMPLETED) {
        throw new BadRequestException('Meeting is still processing; chat is unavailable.');
    }

    const [transcript, intelligence] = await Promise.all([
        transcriptRepository.findTranscriptContent(meeting.id),
        meetingIntelligenceRepository.findIntelligenceStatus(meeting.id),
    ]);

    if (!isUsableTranscript(transcript?.content)) {
        throw new BadRequestException(
            'Meeting transcript is missing or unusable; chat is unavailable.',
        );
    }
    if (intelligence?.status !== IntelligenceStatus.READY) {
        throw new BadRequestException('Meeting intelligence is not ready for chat.');
    }

    const history = await loadRecentTurns(meeting.id);
    const documents = await retrieveDocuments(meeting.id, question);
    const answer = await generateRagAnswer({
        question,
        documents,
        history,
    });

    const [userMessage, assistantMessage] = await chatMessageRepository.createChatTurnPair({
        meetingId: meeting.id,
        question,
        answer: answer.answer,
        citations: answer.citations as unknown as Prisma.InputJsonValue,
    });

    return { userMessage, assistantMessage, answer };
};
