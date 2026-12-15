/** User-facing messages shared by the Actors. */

export const SERVICE_UNAVAILABLE =
    'The BillionVerify service is temporarily unavailable. You have not been charged for unprocessed items. Please try again later.';

export function freePlanLimitMessage(cap: number, unit: string): string {
    return `Free plan limit reached: Apify free plan users can process up to ${cap} ${unit} per run. Upgrade to a paid Apify plan to remove this limit.`;
}

export const SPENDING_LIMIT_REACHED = 'Your maximum cost per run was reached, so the run stopped early. Raise "Maximum cost per run" to process the rest.';
