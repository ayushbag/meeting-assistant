import type { Request, Response } from 'express';

import { HTTPSTATUS } from '../config/http.config.js';
import { asyncHandler } from '../middlewares/asyncHandler.middleware.js';
import { searchMeetingsService } from '../service/search.service.js';
import { searchMeetingsSchema } from '../validation/search.validation.js';

export const searchMeetingsController = asyncHandler(
    async (req: Request, res: Response) => {
        const { query, meetingIds } = searchMeetingsSchema.parse(req.body);
        const userId = req.user!.userId;

        const results = await searchMeetingsService(userId, query, meetingIds);

        return res.status(HTTPSTATUS.OK).json({
            message: 'Search completed successfully',
            ...results,
        });
    },
);
