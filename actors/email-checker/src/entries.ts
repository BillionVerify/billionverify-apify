import {
    emailKey,
    emailsFromValue,
    getField,
    guessEmailField,
    looksLikeEmail,
    type EmailVerificationResult,
} from '@billionverify/core';
import { detectKind, downloadFile, parseEmailFile } from '@billionverify/core/files';

export interface Input {
    emails?: string[];
    datasetIds?: string[];
    fileUrls?: string[];
    emailField?: string;
    maxEmails?: number;
}

export interface Entry {
    email: string;
    /** False when the string cannot be an email address; it is reported without calling the API. */
    valid: boolean;
    origin: 'input' | 'dataset' | 'file';
    /** The original dataset item or file row the email came from. */
    source?: Record<string, unknown>;
}

interface DatasetLike {
    values(): AsyncIterable<Record<string, unknown>>;
}

export interface CollectDeps {
    openDataset: (id: string) => Promise<DatasetLike>;
    fetch?: typeof fetch;
}

/** Collects emails from all input sources, de-duplicated case-insensitively in input order. */
export async function collectEntries(input: Input, deps: CollectDeps): Promise<Entry[]> {
    const entries: Entry[] = [];
    const seen = new Set<string>();
    const limit = input.maxEmails && input.maxEmails > 0 ? input.maxEmails : Number.POSITIVE_INFINITY;

    const add = (email: string, origin: Entry['origin'], source?: Record<string, unknown>): boolean => {
        if (entries.length >= limit) return false;
        if (!email) return true;
        const key = emailKey(email);
        if (seen.has(key)) return true;
        seen.add(key);
        entries.push({ email, valid: looksLikeEmail(email), origin, ...(source ? { source } : {}) });
        return entries.length < limit;
    };

    for (const email of emailsFromValue(input.emails ?? [])) {
        if (!add(email, 'input')) return entries;
    }

    for (const datasetId of (input.datasetIds ?? []).map((id) => id.trim()).filter(Boolean)) {
        const dataset = await deps.openDataset(datasetId);
        for await (const item of dataset.values()) {
            for (const email of emailsFromValue(datasetEmailValue(item, input.emailField))) {
                if (!add(email, 'dataset', item)) return entries;
            }
        }
    }

    for (const url of (input.fileUrls ?? []).map((value) => value.trim()).filter(Boolean)) {
        const file = await downloadFile(url, deps.fetch);
        const rows = await parseEmailFile(file.buffer, detectKind(file.buffer, file.url, file.contentType), input.emailField);
        for (const row of rows) {
            if (!add(row.email, 'file', row.source)) return entries;
        }
    }

    return entries;
}

/** Reads the email value of a dataset item: the given field (dot paths allowed) or a guessed email field. */
export function datasetEmailValue(item: Record<string, unknown>, emailField?: string): unknown {
    if (emailField?.includes('.')) return getField(item, emailField);
    const field = guessEmailField(Object.keys(item), emailField || 'email');
    return field === undefined ? undefined : item[field];
}

const RESULT_FIELDS = [
    'status',
    'score',
    'is_deliverable',
    'is_disposable',
    'is_catchall',
    'is_role',
    'is_free',
    'domain',
    'reason',
    'smtp_result',
    'domain_suggestion',
    'mx_records',
    'verification_mode',
    'retryable',
] as const;

export function toResultItem(entry: Entry, result: EmailVerificationResult, charged: boolean): Record<string, unknown> {
    const item: Record<string, unknown> = { email: entry.email };
    for (const field of RESULT_FIELDS) {
        const value = field === 'mx_records' ? mxHosts(result.mx_records) : result[field];
        if (value !== undefined && value !== null && value !== '') item[field] = value;
    }
    item.charged = charged;
    if (entry.source) item.source = entry.source;
    return item;
}

const HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+\.?$/i;

/** Keeps only real host names; a null MX record ("." or an empty host) yields an empty list. */
function mxHosts(records: unknown): string[] | undefined {
    if (!Array.isArray(records)) return undefined;
    return records.filter((record): record is string => typeof record === 'string' && HOST.test(record.trim()));
}

export function toSyntaxInvalidItem(entry: Entry): Record<string, unknown> {
    return toResultItem(entry, { email: entry.email, status: 'invalid', reason: 'invalid_syntax', is_deliverable: false, retryable: false }, false);
}
