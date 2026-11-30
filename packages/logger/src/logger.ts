import pino from 'pino';

export const logger = pino({
    level: process.env.LOG_LEVEL || 'info',

    redact: {
        paths: [
            'password',
            'secret',
            'token',
            'apiKey',
            'accessKeyId',
            'secretAccessKey',
            'authorization',
            'cookie',
            'req.headers.authorization',
            'req.headers.cookie',
            '*.password',
            '*.secret',
            '*.token',
            '*.apiKey',
            '*.accessKeyId',
            '*.secretAccessKey',
        ],
        censor: '[Redacted]',
    },

    transport:
        process.env.NODE_ENV !== 'production'
            ? {
                  target: 'pino-pretty',
                  options: {
                      colorize: true,
                  },
              }
            : undefined,
});
