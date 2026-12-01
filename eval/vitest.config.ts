import { defineConfig } from 'vitest/config';

export default defineConfig({
    root: '.',
    resolve: {
        alias: [{ find: /^(\.{1,2}\/.*)\.js$/, replacement: '$1' }],
    },
    test: {
        include: ['eval/**/*.test.ts'],
        setupFiles: ['./eval/setup.ts'],
        testTimeout: 30_000,
        hookTimeout: 30_000,
    },
});
