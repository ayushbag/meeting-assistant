import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        // Source files use NodeNext-style `.js` specifiers while the actual
        // source files are `.ts`. Strip them so Vite resolves the TypeScript
        // files directly.
        alias: [{ find: /^(\.{1,2}\/.*)\.js$/, replacement: '$1' }],
    },
    test: {
        include: ['tests/**/*.test.ts'],
        setupFiles: ['./tests/setup.ts'],
        testTimeout: 30_000,
        hookTimeout: 30_000,
    },
});
