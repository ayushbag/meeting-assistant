import z from 'zod';

import { commonIntelligenceSchema, findingSchema } from './common.js';

export const lectureIntelligenceSchema = commonIntelligenceSchema.extend({
    learningObjectives: z.array(z.string()),
    concepts: z.array(findingSchema),
});

export type LectureIntelligence = z.infer<typeof lectureIntelligenceSchema>;
