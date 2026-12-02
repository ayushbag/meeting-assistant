import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const command = isWindows ? 'cmd.exe' : 'pnpm';
const args = isWindows
    ? ['/d', '/s', '/c', 'pnpm exec vitest run --config eval/vitest.config.ts eval/parity.test.ts']
    : ['exec', 'vitest', 'run', '--config', 'eval/vitest.config.ts', 'eval/parity.test.ts'];
const child = spawn(command, args, {
    stdio: 'inherit',
    env: {
        ...process.env,
        RUN_LIVE_PROVIDER_PARITY: '1',
    },
});

child.on('exit', (code) => {
    process.exit(code ?? 1);
});
