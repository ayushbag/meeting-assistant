import z from 'zod';

import { commonIntelligenceSchema, findingSchema } from './common.js';

export const reviewIntelligenceSchema = commonIntelligenceSchema.extend({
    reviewedItems: z.array(findingSchema),
    findings: z.array(
        findingSchema.extend({
            severity: z.enum(['low', 'medium', 'high']).optional(),
        }),
    ),
});

export type ReviewIntelligence = z.infer<typeof reviewIntelligenceSchema>;
