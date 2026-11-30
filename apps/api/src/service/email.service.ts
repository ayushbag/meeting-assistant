import nodemailer from 'nodemailer';
import { logger } from '@repo/logger';
import { env } from '../config/app.config.js';

export type SecurityEmail = {
    to: string;
    subject: string;
    text: string;
    purpose: 'verify_email' | 'reset_password';
    /** Development-only fallback link; never logged in production. */
    devLink: string;
};

const createTransport = () => {
    if (!env.SMTP_HOST) return undefined;

    const port = env.SMTP_PORT ?? 587;
    const auth =
        env.SMTP_USER && env.SMTP_PASSWORD
            ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
            : undefined;

    return nodemailer.createTransport({
        host: env.SMTP_HOST,
        port,
        secure: port === 465,
        auth,
    });
};

/**
 * Deliver security email through SMTP when configured. Local development logs
 * the link instead so verification and reset flows can be exercised without an
 * external mail provider. Production never logs the token-bearing link.
 */
export const sendSecurityEmail = async (message: SecurityEmail): Promise<boolean> => {
    const transport = createTransport();

    if (!transport) {
        if (env.NODE_ENV === 'production') {
            logger.error(
                { event: 'email.not_configured', purpose: message.purpose },
                'Security email skipped because SMTP is not configured',
            );
            return false;
        }

        logger.info(
            {
                event: 'email.dev_link',
                purpose: message.purpose,
                to: message.to,
                link: message.devLink,
            },
            'Development security email link',
        );
        return true;
    }

    try {
        await transport.sendMail({
            from: env.EMAIL_FROM,
            to: message.to,
            subject: message.subject,
            text: message.text,
        });
        logger.info({ event: 'email.sent', purpose: message.purpose }, 'Security email sent');
        return true;
    } catch (error) {
        logger.error(
            { err: error, event: 'email.send_failed', purpose: message.purpose },
            'Failed to send security email',
        );
        return false;
    }
};
