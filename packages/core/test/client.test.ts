import { describe, expect, it, vi } from 'vitest';
import { BillionVerifyApiError, BillionVerifyClient, rateLimitDelayMs } from '../src/client.ts';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

function setup(responses: (Response | Error)[]) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), init: init ?? {} });
        const next = responses.shift();
        if (!next) throw new Error('no more responses');
        if (next instanceof Error) throw next;
        return next;
    });
    const sleeps: number[] = [];
    const client = new BillionVerifyClient({
        apiKey: 'test-key',
        fetch: fetchMock as unknown as typeof fetch,
        sleep: async (ms) => {
            sleeps.push(ms);
        },
    });
    return { client, calls, sleeps };
}

describe('BillionVerifyClient', () => {
    it('sends the key header and unwraps the envelope', async () => {
        const { client, calls } = setup([json(200, { success: true, data: { results: [{ email: 'a@b.com', status: 'valid' }] } })]);
        const response = await client.verifyBulk(['a@b.com']);
        expect(response.results[0]!.status).toBe('valid');
        expect(calls[0]!.url).toBe('https://api.billionverify.com/v1/verify/bulk');
        expect((calls[0]!.init.headers as Record<string, string>)['BV-API-KEY']).toBe('test-key');
        expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ emails: ['a@b.com'] });
    });

    it('rejects more than 50 emails and skips empty batches', async () => {
        const { client, calls } = setup([]);
        await expect(client.verifyBulk(Array.from({ length: 51 }, (_, i) => `${i}@x.com`))).rejects.toThrow('at most 50');
        expect(await client.verifyBulk([])).toEqual({ results: [] });
        expect(calls).toHaveLength(0);
    });

    it('retries 429 using Retry-After, then 5xx and network errors with backoff', async () => {
        const { client, sleeps } = setup([
            json(429, { success: false, message: 'Rate limit exceeded' }, { 'retry-after': '3' }),
            json(503, { success: false, message: 'busy' }),
            new TypeError('fetch failed'),
            json(200, { success: true, data: { results: [{ email: 'a@b.com', status: 'valid' }] } }),
        ]);
        const response = await client.verifyBulk(['a@b.com']);
        expect(response.results).toHaveLength(1);
        expect(sleeps).toEqual([3000, 2000, 4000]);
    });

    it('throws API errors with the server message and does not retry 4xx', async () => {
        const { client, calls } = setup([json(400, { success: false, message: 'Invalid request', error: { code: 'INVALID_EMAILS', message: 'bad emails' } })]);
        const error = await client.verifyBulk(['x']).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(BillionVerifyApiError);
        expect((error as BillionVerifyApiError).message).toBe('Invalid request: bad emails');
        expect((error as BillionVerifyApiError).code).toBe('INVALID_EMAILS');
        expect((error as BillionVerifyApiError).isServiceFailure).toBe(false);
        expect(calls).toHaveLength(1);
    });

    it('marks key and credit failures as service failures', async () => {
        const { client } = setup([json(402, { success: false, message: 'Insufficient credits' })]);
        const error = (await client.verifyBulk(['a@b.com']).catch((e: unknown) => e)) as BillionVerifyApiError;
        expect(error.status).toBe(402);
        expect(error.isServiceFailure).toBe(true);
    });

    it('gives up after the last attempt', async () => {
        const { client } = setup(Array.from({ length: 6 }, () => json(500, { success: false, message: 'boom' })));
        const error = (await client.verifyBulk(['a@b.com']).catch((e: unknown) => e)) as BillionVerifyApiError;
        expect(error.status).toBe(500);
    });

    it('treats success:false with HTTP 200 as an error', async () => {
        const { client } = setup([json(200, { success: false, message: 'Not allowed' })]);
        await expect(client.verifyBulk(['a@b.com'])).rejects.toThrow('Not allowed');
    });
});

describe('rateLimitDelayMs', () => {
    it('uses X-RateLimit-Reset (seconds) and clamps to 1-60 s', () => {
        const now = 1_700_000_000_000;
        expect(rateLimitDelayMs(new Headers({ 'x-ratelimit-reset': String(now / 1000 + 5) }), 1, now)).toBe(5000);
        expect(rateLimitDelayMs(new Headers({ 'retry-after': '600' }), 1, now)).toBe(60000);
        expect(rateLimitDelayMs(new Headers(), 3, now)).toBe(4000);
    });
});
