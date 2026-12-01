import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { asyncHandler } from './middlewares/asyncHandler.middleware.js';
import { errorHandler } from './middlewares/errorHandler.middleware.js';
import { env } from './config/app.config.js';
import authRoutes from './routes/auth.routes.js';
import { meetingRoutes } from './routes/meeting.routes.js';
import { searchRoutes } from './routes/search.routes.js';
import { authenticate } from './middlewares/auth.middleware.js';
import { requestIdMiddleware } from './middlewares/request-id.middleware.js';
import { getReadiness } from './service/health.service.js';
import { ErrorCodeEnum } from './enums/error-code.enum.js';

export const app: Express = express();
const BASE_PATH = env.BASE_PATH;

app.use(helmet());

// request ID and HTTP request metrics must wrap every route
app.use(requestIdMiddleware);

// parse incoming JSON and URL encoded payloads with an explicit size cap
app.use(express.json({ limit: env.JSON_BODY_LIMIT }));
app.use(express.urlencoded({ extended: true, limit: env.JSON_BODY_LIMIT }));

// parse cookies (needed for JWT auth middleware)
app.use(cookieParser());

// enable CORS for frontend origin
app.use(
    cors({
        origin: env.FRONTEND_ORIGIN,
        credentials: true,
    }),
);

// Prisma maps BigInt columns (e.g. Recording.size) to JS BigInt, which
// JSON.stringify cannot serialize. Convert BigInt values to Number so every
// res.json() payload serializes cleanly.
app.set('json replacer', (_key: string, value: unknown) => {
    return typeof value === 'bigint' ? Number(value) : value;
});

// liveness: process is running; readiness: dependencies are reachable
app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'live' });
});

app.get('/health/live', (_req, res) => {
    res.status(200).json({ status: 'live' });
});

app.get(
    '/health/ready',
    asyncHandler(async (req, res) => {
        const result = await getReadiness(req.requestId);
        res.status(result.status === 'ready' ? 200 : 503).json(result);
    }),
);

// API routes
app.use(`${BASE_PATH}/auth`, authRoutes);
app.use(`${BASE_PATH}/meetings`, authenticate, meetingRoutes);
app.use(`${BASE_PATH}/search`, authenticate, searchRoutes);

// unknown routes use the same JSON envelope as application errors
app.use((req, res) => {
    res.status(404).json({
        message: 'Resource not found',
        errorCode: ErrorCodeEnum.RESOURCE_NOT_FOUND,
        requestId: req.requestId,
    });
});

// centralised error handling
app.use(errorHandler);
