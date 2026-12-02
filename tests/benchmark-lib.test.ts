import { describe, expect, test } from 'vitest';

import {
    calculateCost,
    estimateTokens,
    percentile,
    round,
} from '../scripts/benchmark/lib.js';
import type { Pricing } from '../scripts/benchmark/lib.js';

const pricing: Pricing = {
    asOf: '2026-12-01',
    currency: 'USD',
    source: 'test fixture',
    providers: {
        gemini: {
            free: {
                inputPer1M: 0,
                outputPer1M: 0,
                audioPerMinute: 0,
            },
            paid: {
                inputPer1M: 0.5,
                outputPer1M: 2,
                audioPerMinute: 0.1,
            },
        },
        groq: {
            free: { audioPerMinute: 0 },
            paid: { audioPerMinute: null },
        },
    },
};

describe('benchmark helpers', () => {
    test('uses nearest-rank percentiles', () => {
        expect(percentile([], 50)).toBe(0);
        expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
        expect(percentile([5, 1, 3, 2, 4], 95)).toBe(5);
    });

    test('estimates tokens from character count', () => {
        expect(estimateTokens('')).toBe(0);
        expect(estimateTokens('1234')).toBe(1);
        expect(estimateTokens('12345')).toBe(2);
    });

    test('calculates free and paid tiers separately', () => {
        const cost = calculateCost(pricing, {
            inputTokens: 1_000_000,
            outputTokens: 1_000_000,
            audioSeconds: 60,
        });

        expect(cost.freeTierUsd).toBe(0);
        expect(cost.paidUsd).toBe(2.6);
    });

    test('returns null when a tier is not configured', () => {
        const cost = calculateCost(
            {
                ...pricing,
                providers: {
                    ...pricing.providers,
                    gemini: {
                        ...pricing.providers.gemini,
                        paid: {
                            inputPer1M: null,
                            outputPer1M: null,
                            audioPerMinute: null,
                        },
                    },
                },
            },
            {
                inputTokens: 10,
                outputTokens: 10,
                audioSeconds: 60,
            },
        );

        expect(cost.freeTierUsd).toBe(0);
        expect(cost.paidUsd).toBeNull();
    });

    test('rounds to a fixed number of digits', () => {
        expect(round(1.23456, 3)).toBe(1.235);
        expect(round(1.23456, 6)).toBe(1.23456);
    });
});
