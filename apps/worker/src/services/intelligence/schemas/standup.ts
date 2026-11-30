import z from 'zod';

import { commonIntelligenceSchema, findingSchema } from './common.js';

export const standupIntelligenceSchema = commonIntelligenceSchema.extend({
    completedWork: z.array(findingSchema),
    currentWork: z.array(findingSchema),
    blockers: z.array(findingSchema),
});

export type StandupIntelligence = z.infer<typeof standupIntelligenceSchema>;
