import { z } from 'zod';

export const searchMeetingsSchema = z.object({
    query: z
        .string()
        .trim()
        .min(1, 'Search query is required')
        .max(1000, 'Search query cannot exceed 1000 characters'),
    meetingIds: z.array(z.string().trim().min(1)).max(50).optional(),
});
