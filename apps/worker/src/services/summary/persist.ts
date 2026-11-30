import { summaryRepository } from '@repo/db/repositories';

type PersistSummaryOptions = {
    promptVersion?: string;
    model?: string;
};

export const persistSummary = async (
    meetingId: string,
    markdown: string,
    options: PersistSummaryOptions = {},
) => {
    return summaryRepository.upsertSummary(meetingId, markdown, {
        promptVersion: options.promptVersion,
        model: options.model,
    });
};
