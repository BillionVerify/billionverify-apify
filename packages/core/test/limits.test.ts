import { describe, expect, it } from 'vitest';
import { allowedCount, chunk, freePlanCap, positiveIntFromEnv, runPool } from '../src/limits.ts';

describe('allowedCount', () => {
    it('takes the smallest defined limit, never negative', () => {
        expect(allowedCount(10, undefined, 3.7)).toBe(3);
        expect(allowedCount(Number.POSITIVE_INFINITY, 5)).toBe(5);
        expect(allowedCount(-2)).toBe(0);
        expect(allowedCount(undefined)).toBe(Number.POSITIVE_INFINITY);
    });
});

describe('freePlanCap', () => {
    const env = (vars: Record<string, string>) => vars as NodeJS.ProcessEnv;
    it('applies only to free users on the platform with a configured cap', () => {
        expect(freePlanCap({ isAtHome: true, env: env({ APIFY_USER_IS_PAYING: '0', FREE_PLAN_MAX_EMAILS_PER_RUN: '100' }) })).toBe(100);
        expect(freePlanCap({ isAtHome: true, env: env({ APIFY_USER_IS_PAYING: '1', FREE_PLAN_MAX_EMAILS_PER_RUN: '100' }) })).toBeUndefined();
        expect(freePlanCap({ isAtHome: false, env: env({ FREE_PLAN_MAX_EMAILS_PER_RUN: '100' }) })).toBeUndefined();
        expect(freePlanCap({ isAtHome: true, env: env({ FREE_PLAN_MAX_EMAILS_PER_RUN: '' }) })).toBeUndefined();
    });
    it('ignores invalid numbers', () => {
        expect(positiveIntFromEnv('abc')).toBeUndefined();
        expect(positiveIntFromEnv('0')).toBeUndefined();
        expect(positiveIntFromEnv('1.5')).toBeUndefined();
    });
});

describe('runPool', () => {
    it('processes every item with bounded concurrency', async () => {
        let active = 0;
        let peak = 0;
        const seen: number[] = [];
        await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
            active++;
            peak = Math.max(peak, active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            seen.push(item);
            active--;
        });
        expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(peak).toBe(3);
    });
    it('handles empty input', async () => {
        await runPool([], 4, async () => {
            throw new Error('not called');
        });
    });
});

describe('chunk', () => {
    it('splits into fixed-size groups', () => {
        expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    });
});
