import { Actor, log } from 'apify';
import {
    allowedCount,
    BillionVerifyApiError,
    BillionVerifyClient,
    chunk,
    freePlanCap,
    freePlanLimitMessage,
    runPool,
    SERVICE_UNAVAILABLE,
    SPENDING_LIMIT_REACHED,
    type EmailVerificationResult,
} from '@billionverify/core';
import { collectEntries, toResultItem, toSyntaxInvalidItem, type Entry, type Input } from './entries.ts';

export const EVENT = 'email-verified';
const BATCH_SIZE = 50;
const CONCURRENCY = 8;

interface State {
    /** Index of the next entry to process; survives migrations and restarts. */
    next: number;
    /** Emails sent to the API so far (counts toward the free-plan cap). */
    verified: number;
    charged: number;
    free: number;
}

await Actor.init();

try {
    const input = (await Actor.getInput<Input>()) ?? {};
    const apiKey = process.env.BILLIONVERIFY_API_KEY;
    if (!apiKey) {
        log.error('BILLIONVERIFY_API_KEY is not configured for this Actor.');
        await Actor.fail(SERVICE_UNAVAILABLE);
    }
    const client = new BillionVerifyClient({ apiKey: apiKey!, baseUrl: process.env.BILLIONVERIFY_BASE_URL, userAgent: 'billionverify-apify/email-checker' });

    const entries = await collectEntries(input, {
        openDataset: async (id) => Actor.openDataset({ id }, { forceCloud: true }),
    });
    if (entries.length === 0) {
        await Actor.exit({ statusMessage: 'No email addresses found in the input. Add emails, a dataset or a file URL.' });
    }
    log.info(`Found ${entries.length} unique email addresses to verify.`);

    const state = await Actor.useState<State>('VERIFIER_STATE', { next: 0, verified: 0, charged: 0, free: 0 });
    const charging = Actor.getChargingManager();
    const cap = freePlanCap({ isAtHome: Actor.isAtHome(), env: process.env });
    let stopMessage: string | undefined;

    while (state.next < entries.length) {
        const wave = entries.slice(state.next, state.next + BATCH_SIZE * CONCURRENCY);
        const budget = allowedCount(charging.calculateMaxEventChargeCountWithinLimit(EVENT), cap === undefined ? undefined : cap - state.verified);
        const { taken, toVerify } = takeWithinBudget(wave, budget);
        if (taken.length === 0) {
            stopMessage = cap !== undefined && state.verified >= cap ? freePlanLimitMessage(cap, 'emails') : SPENDING_LIMIT_REACHED;
            break;
        }

        const results = new Map<Entry, EmailVerificationResult>();
        await runPool(chunk(toVerify, BATCH_SIZE), CONCURRENCY, async (batch) => {
            const response = await client.verifyBulk(batch.map((entry) => entry.email));
            const byEmail = new Map((response.results ?? []).map((result) => [result.email?.toLowerCase(), result]));
            batch.forEach((entry, index) => {
                // Match by address; fall back to position (the API answers in request order).
                const result = byEmail.get(entry.email.toLowerCase()) ?? response.results?.[index];
                if (result) results.set(entry, result);
            });
        });

        const chargedItems: Record<string, unknown>[] = [];
        const freeItems: Record<string, unknown>[] = [];
        for (const entry of taken) {
            if (!entry.valid) {
                freeItems.push(toSyntaxInvalidItem(entry));
                continue;
            }
            const result = results.get(entry) ?? unknownResult(entry.email);
            // Same rule as the BillionVerify API: "unknown" means no conclusion and is never billed.
            if (result.status === 'unknown') freeItems.push(toResultItem(entry, result, false));
            else chargedItems.push(toResultItem(entry, result, true));
        }

        if (freeItems.length > 0) await Actor.pushData(freeItems);
        if (chargedItems.length > 0) await Actor.pushData(chargedItems, EVENT);
        state.next += taken.length;
        state.verified += toVerify.length;
        state.charged += chargedItems.length;
        state.free += freeItems.length;

        await Actor.setStatusMessage(`Verified ${state.next} of ${entries.length} emails (${state.charged} with a definitive result).`);
        if (taken.length < wave.length) {
            stopMessage = cap !== undefined && state.verified >= cap ? freePlanLimitMessage(cap, 'emails') : SPENDING_LIMIT_REACHED;
            break;
        }
    }

    const summary = `Done: ${state.charged} emails verified, ${state.free} free results (unknown or invalid syntax)${state.next < entries.length ? `, ${entries.length - state.next} not processed` : ''}.`;
    log.info(summary);
    await Actor.exit({ statusMessage: stopMessage ? `${stopMessage} ${summary}` : summary });
} catch (error) {
    if (error instanceof BillionVerifyApiError && error.isServiceFailure) {
        // Our service key failed (invalid, out of credits) or the API is down: not the user's fault.
        log.error(`BillionVerify API error ${error.status}${error.code ? ` (${error.code})` : ''}`);
        await Actor.fail(SERVICE_UNAVAILABLE);
    }
    const message = error instanceof Error ? error.message : String(error);
    log.error(message);
    await Actor.fail(message);
}

/**
 * Takes entries from the wave until `budget` emails would be sent to the API.
 * Entries that fail the local syntax check cost nothing and never count.
 */
function takeWithinBudget(wave: Entry[], budget: number): { taken: Entry[]; toVerify: Entry[] } {
    const taken: Entry[] = [];
    const toVerify: Entry[] = [];
    for (const entry of wave) {
        if (entry.valid) {
            if (toVerify.length >= budget) break;
            toVerify.push(entry);
        }
        taken.push(entry);
    }
    return { taken, toVerify };
}

function unknownResult(email: string): EmailVerificationResult {
    return { email, status: 'unknown', reason: 'no_result', retryable: true };
}
