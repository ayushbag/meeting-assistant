import { Router } from 'express';

import { searchMeetingsController } from '../controller/search.controller.js';
import { expensiveRateLimiter } from '../middlewares/rate-limit.middleware.js';

export const searchRoutes: Router = Router();

searchRoutes.use(expensiveRateLimiter);

searchRoutes.post('/', searchMeetingsController);
