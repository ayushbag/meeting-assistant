import z from 'zod';

import { commonIntelligenceSchema, findingSchema } from './common.js';

export const brainstormIntelligenceSchema = commonIntelligenceSchema.extend({
    ideas: z.array(
        findingSchema.extend({
            category: z.string().optional(),
        }),
    ),
    evaluations: z.array(
        findingSchema.extend({
            assessment: z.enum(['positive', 'negative', 'neutral']).optional(),
        }),
    ),
    selectedIdeas: z.array(z.string()),
});

export type BrainstormIntelligence = z.infer<typeof brainstormIntelligenceSchema>;
