import { spawnSync } from 'node:child_process';

const baselinePaths = [
    'documentation/eval/baseline.json',
    'documentation/eval/baseline.md',
];

const diff = spawnSync(
    'git',
    ['diff', '--exit-code', 'HEAD', '--', ...baselinePaths],
    { stdio: 'inherit' },
);

if (diff.error) {
    console.error(diff.error.message);
    process.exit(1);
}

if (diff.status !== 0) {
    process.exit(diff.status ?? 1);
}

const status = spawnSync('git', ['status', '--porcelain', '--', ...baselinePaths], {
    encoding: 'utf8',
});

if (status.error) {
    console.error(status.error.message);
    process.exit(1);
}

if (status.status !== 0) {
    console.error(status.stderr.trim());
    process.exit(status.status ?? 1);
}

if (status.stdout.trim()) {
    console.error(
        'Evaluation baseline changed or is not committed. Run `pnpm eval:update` and commit the baseline.',
    );
    process.exit(1);
}
