/**
 * Minimal BillionVerify REST client used by the Actors.
 *
 * Every response is wrapped in `{ success, code, message, data }`; the client
 * returns `data` and turns failures into `BillionVerifyApiError`. Rate limits
 * (429), server errors (5xx) and network failures are retried with backoff.
 * The API key is only ever sent in the `BV-API-KEY` header and never logged.
 */

export const DEFAULT_BASE_URL = 'https://api.billionverify.com';

export type Fetch = typeof fetch;
export type Sleep = (ms: number) => Promise<void>;

export interface ClientOptions {
    apiKey: string;
    baseUrl?: string;
    fetch?: Fetch;
    sleep?: Sleep;
    /** Total attempts per request, including the first one. */
    maxAttempts?: number;
    /** Per-request timeout in milliseconds. */
    timeoutMs?: number;
    /** Identifies the caller in the `User-Agent` header. */
    userAgent?: string;
}

export class BillionVerifyApiError extends Error {
    readonly status: number;
    readonly code: string | undefined;

    constructor(status: number, message: string, code?: string) {
        super(message);
        this.name = 'BillionVerifyApiError';
        this.status = status;
        this.code = code;
    }

    /**
     * True when the failure is on our side (bad or unfunded service key), not
     * caused by the user's input. The Actor must not blame the user for these.
     */
    get isServiceFailure(): boolean {
        return this.status === 401 || this.status === 402 || this.status === 403 || this.status >= 500;
    }
}

export interface EmailVerificationResult {
    email: string;
    status: 'valid' | 'invalid' | 'unknown' | 'risky' | 'disposable' | 'catchall' | 'role';
    score?: number;
    is_deliverable?: boolean;
    is_disposable?: boolean;
    is_catchall?: boolean;
    is_role?: boolean;
    is_free?: boolean;
    domain?: string;
    reason?: string;
    smtp_result?: string;
    domain_suggestion?: string;
    mx_records?: string[] | null;
    verification_mode?: string;
    retryable?: boolean;
    credits_used?: number;
    [key: string]: unknown;
}

export interface BulkVerifyResponse {
    results: EmailVerificationResult[];
    credits_used?: number;
}

const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 60_000;

export const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class BillionVerifyClient {
    readonly #apiKey: string;
    readonly #baseUrl: string;
    readonly #fetch: Fetch;
    readonly #sleep: Sleep;
    readonly #maxAttempts: number;
    readonly #timeoutMs: number;
    readonly #userAgent: string;

    constructor(options: ClientOptions) {
        if (!options.apiKey) throw new Error('BillionVerify API key is missing');
        this.#apiKey = options.apiKey;
        this.#baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
        this.#fetch = options.fetch ?? fetch;
        this.#sleep = options.sleep ?? defaultSleep;
        this.#maxAttempts = options.maxAttempts ?? 6;
        this.#timeoutMs = options.timeoutMs ?? 120_000;
        this.#userAgent = options.userAgent ?? 'billionverify-apify';
    }

    /** Verifies up to 50 emails in one synchronous request. */
    async verifyBulk(emails: string[]): Promise<BulkVerifyResponse> {
        if (emails.length === 0) return { results: [] };
        if (emails.length > 50) throw new Error('verifyBulk accepts at most 50 emails per request');
        return this.request<BulkVerifyResponse>('POST', '/v1/verify/bulk', { emails });
    }

    async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
        let lastError: unknown;
        for (let attempt = 1; attempt <= this.#maxAttempts; attempt++) {
            let response: Response;
            try {
                response = await this.#fetch(`${this.#baseUrl}${path}`, {
                    method,
                    headers: {
                        'BV-API-KEY': this.#apiKey,
                        Accept: 'application/json',
                        'User-Agent': this.#userAgent,
                        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                    },
                    body: body === undefined ? undefined : JSON.stringify(body),
                    signal: AbortSignal.timeout(this.#timeoutMs),
                });
            } catch (error) {
                // Network failure or timeout: retry with exponential backoff.
                lastError = error;
                if (attempt < this.#maxAttempts) await this.#sleep(backoffMs(attempt));
                continue;
            }

            const payload = await readJson(response);
            if (response.ok && (payload as { success?: unknown } | undefined)?.success !== false) {
                const envelope = payload as { data?: T } | undefined;
                return (envelope?.data ?? payload) as T;
            }

            const error = toApiError(response.status, payload);
            if (response.status === 429 || response.status >= 500) {
                lastError = error;
                if (attempt < this.#maxAttempts) {
                    await this.#sleep(response.status === 429 ? rateLimitDelayMs(response.headers, attempt) : backoffMs(attempt));
                }
                continue;
            }
            throw error;
        }
        if (lastError instanceof BillionVerifyApiError) throw lastError;
        throw new BillionVerifyApiError(503, `BillionVerify API is unreachable: ${errorMessage(lastError)}`);
    }
}

export function backoffMs(attempt: number): number {
    return Math.min(RETRY_BASE_MS * 2 ** (attempt - 1), RETRY_MAX_MS);
}

/** Delay before retrying a 429, from `Retry-After` or `X-RateLimit-Reset`, else backoff. */
export function rateLimitDelayMs(headers: Headers, attempt: number, now = Date.now()): number {
    const retryAfter = Number(headers.get('retry-after'));
    if (Number.isFinite(retryAfter) && retryAfter > 0) return clamp(retryAfter * 1_000);
    const reset = Number(headers.get('x-ratelimit-reset'));
    if (Number.isFinite(reset) && reset > 0) {
        const resetMs = reset > 1e12 ? reset : reset * 1_000;
        if (resetMs > now) return clamp(resetMs - now);
    }
    return backoffMs(attempt);
}

function clamp(ms: number): number {
    return Math.min(Math.max(ms, RETRY_BASE_MS), RETRY_MAX_MS);
}

async function readJson(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) return undefined;
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

function toApiError(status: number, payload: unknown): BillionVerifyApiError {
    const body = (payload ?? {}) as { message?: unknown; code?: unknown; error?: { message?: unknown; code?: unknown } };
    const parts = [body.message, body.error?.message].filter((part): part is string => typeof part === 'string' && part.length > 0);
    const message = [...new Set(parts)].join(': ') || `HTTP ${status}`;
    const code = typeof body.error?.code === 'string' ? body.error.code : typeof body.code === 'string' ? body.code : undefined;
    return new BillionVerifyApiError(status, message, code);
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
