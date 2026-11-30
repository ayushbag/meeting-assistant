/**
 * persist.ts
 * It takes the final verified intelligence:
 * and saves it to your database.
 */

import {
    meetingIntelligenceRepository,
    type PersistIntelligenceInput,
} from '@repo/db/repositories';

export type { PersistIntelligenceInput };

export const persistIntelligence = async (input: PersistIntelligenceInput) => {
    return meetingIntelligenceRepository.resolveIntelligence(input);
};
