/** Spending and plan limits that decide how much work a run may do. */

/** The smallest of the given limits; undefined limits are ignored. Never negative. */
export function allowedCount(...limits: (number | undefined)[]): number {
    const defined = limits.filter((limit): limit is number => limit !== undefined && Number.isFinite(limit));
    if (defined.length === 0) return Number.POSITIVE_INFINITY;
    return Math.max(0, Math.floor(Math.min(...defined)));
}

/** Parses a positive integer from an environment variable; empty or invalid means "no limit". */
export function positiveIntFromEnv(value: string | undefined): number | undefined {
    if (value === undefined || value.trim() === '') return undefined;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export interface PlanLimitOptions {
    isAtHome: boolean;
    env: NodeJS.ProcessEnv;
}

/**
 * Per-run cap for users on the Apify free plan, from the Actor's
 * `FREE_PLAN_MAX_EMAILS_PER_RUN` environment variable. Returns undefined for
 * paying users, local runs, or when no cap is configured.
 */
export function freePlanCap({ isAtHome, env }: PlanLimitOptions): number | undefined {
    if (!isAtHome || env.APIFY_USER_IS_PAYING === '1') return undefined;
    return positiveIntFromEnv(env.FREE_PLAN_MAX_EMAILS_PER_RUN);
}

/** Runs `worker` over `items` with at most `concurrency` calls in flight. */
export async function runPool<T>(items: readonly T[], concurrency: number, worker: (item: T, index: number) => Promise<void>): Promise<void> {
    let next = 0;
    const lanes = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
        while (next < items.length) {
            const index = next++;
            await worker(items[index]!, index);
        }
    });
    await Promise.all(lanes);
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
    return chunks;
}
