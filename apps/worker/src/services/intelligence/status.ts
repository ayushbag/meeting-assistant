import { meetingIntelligenceRepository } from '@repo/db/repositories';

type IntelligenceStatus = 'PENDING' | 'CLASSIFYING' | 'EXTRACTING' | 'MERGING' | 'READY' | 'FAILED';

/**
 * Reset the intelligence status for a run. Upsert makes retries safe: a job
 * that failed previously can create a fresh PENDING row instead of crashing
 * on the unique meetingId constraint.
 */
export const createIntelligenceStatus = async (meetingId: string) => {
    return meetingIntelligenceRepository.createIntelligenceStatus(meetingId);
};

export const updateIntelligenceStatus = async (meetingId: string, status: IntelligenceStatus) => {
    return meetingIntelligenceRepository.updateIntelligenceStatus(meetingId, status);
};

export const failIntelligence = async (meetingId: string, error: unknown) => {
    return meetingIntelligenceRepository.failIntelligence(
        meetingId,
        error instanceof Error ? error.message : String(error),
    );
};
