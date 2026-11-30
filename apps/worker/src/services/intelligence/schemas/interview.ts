import z from 'zod';

import { commonIntelligenceSchema, findingSchema } from './common.js';

export const interviewIntelligenceSchema = commonIntelligenceSchema.extend({
    candidateSignals: z.array(
        findingSchema.extend({
            assessment: z.enum(['positive', 'negative', 'neutral']).optional(),
        }),
    ),
    roleRequirements: z.array(z.string()),
    questionsAsked: z.array(z.string()),
});

export type InterviewIntelligence = z.infer<typeof interviewIntelligenceSchema>;
