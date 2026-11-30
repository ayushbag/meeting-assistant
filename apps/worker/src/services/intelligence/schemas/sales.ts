import z from 'zod';

import { commonIntelligenceSchema, findingSchema } from './common.js';

export const salesIntelligenceSchema = commonIntelligenceSchema.extend({
    customerNeeds: z.array(findingSchema),
    objections: z.array(
        findingSchema.extend({
            response: z.string().optional(),
        }),
    ),
    nextSteps: z.array(z.string()),
});

export type SalesIntelligence = z.infer<typeof salesIntelligenceSchema>;
