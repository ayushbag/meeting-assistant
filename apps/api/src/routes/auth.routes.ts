import { Router, type Router as RouterType } from 'express';
import {
    registerUserController,
    loginUserController,
    logoutUserController,
    googleLoginController,
    googleCallbackController,
    refreshTokenController,
    verifyEmailController,
    requestPasswordResetController,
    resetPasswordController,
} from '../controller/auth.controller.js';
import { authRateLimiter } from '../middlewares/rate-limit.middleware.js';

const authRoutes: RouterType = Router();

authRoutes.use(authRateLimiter);

authRoutes.post('/register', registerUserController);
authRoutes.post('/login', loginUserController);
authRoutes.post('/logout', logoutUserController);
authRoutes.post('/refresh', refreshTokenController);
authRoutes.post('/verify-email', verifyEmailController);
authRoutes.post('/forgot-password', requestPasswordResetController);
authRoutes.post('/reset-password', resetPasswordController);

authRoutes.get('/google', googleLoginController);
authRoutes.get('/google/callback', googleCallbackController);

export default authRoutes;
