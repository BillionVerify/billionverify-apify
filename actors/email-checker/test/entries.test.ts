import { describe, expect, it } from 'vitest';
import { collectEntries, datasetEmailValue, toResultItem, toSyntaxInvalidItem } from '../src/entries.ts';

const dataset = (items: Record<string, unknown>[]) => ({
    async *values() {
        yield* items;
    },
});

describe('collectEntries', () => {
    it('merges list, dataset and file sources in order and de-duplicates case-insensitively', async () => {
        const datasets: Record<string, Record<string, unknown>[]> = {
            ds1: [
                { title: 'Acme', email: 'Jane@acme.com' },
                { title: 'Beta', emails: ['info@beta.io', 'sales@beta.io'] },
                { title: 'No email' },
            ],
        };
        const fetchFile = (async () => new Response('name,email\nC,c@gamma.dev\nDup,info@beta.io\n', { headers: { 'content-type': 'text/csv' } })) as typeof fetch;
        const entries = await collectEntries(
            { emails: ['jane@ACME.com', 'not-an-email@', 'x@y.com'], datasetIds: ['ds1'], fileUrls: ['https://files.example/list.csv'] },
            { openDataset: async (id) => dataset(datasets[id]!), fetch: fetchFile },
        );
        expect(entries.map((entry) => [entry.email, entry.origin, entry.valid])).toEqual([
            ['jane@acme.com', 'input', true],
            ['not-an-email@', 'input', false],
            ['x@y.com', 'input', true],
            ['info@beta.io', 'dataset', true],
            ['sales@beta.io', 'dataset', true],
            ['c@gamma.dev', 'file', true],
        ]);
        expect(entries[3]!.source).toEqual({ title: 'Beta', emails: ['info@beta.io', 'sales@beta.io'] });
        expect(entries[5]!.source).toEqual({ name: 'C', email: 'c@gamma.dev' });
    });

    it('stops at maxEmails without reading further sources', async () => {
        let opened = false;
        const entries = await collectEntries(
            { emails: ['a@x.com', 'b@x.com', 'c@x.com'], datasetIds: ['ds'], maxEmails: 2 },
            {
                openDataset: async () => {
                    opened = true;
                    return dataset([]);
                },
            },
        );
        expect(entries.map((entry) => entry.email)).toEqual(['a@x.com', 'b@x.com']);
        expect(opened).toBe(false);
    });
});

describe('datasetEmailValue', () => {
    it('reads explicit, nested and guessed fields', () => {
        expect(datasetEmailValue({ contact: { mail: 'a@b.com' } }, 'contact.mail')).toBe('a@b.com');
        expect(datasetEmailValue({ 'Work Email': 'a@b.com' })).toBe('a@b.com');
        expect(datasetEmailValue({ name: 'x' })).toBeUndefined();
    });
});

describe('result items', () => {
    it('keeps verdict fields, drops empty ones and attaches the source row', () => {
        const item = toResultItem(
            { email: 'a@b.com', valid: true, origin: 'dataset', source: { name: 'A' } },
            { email: 'a@b.com', status: 'valid', score: 0.95, is_deliverable: true, domain_suggestion: '', credits_used: 1 },
            true,
        );
        expect(item).toEqual({ email: 'a@b.com', status: 'valid', score: 0.95, is_deliverable: true, charged: true, source: { name: 'A' } });
    });

    it('keeps only host names in mx_records', () => {
        const nullMx = toResultItem({ email: 'a@example.com', valid: true, origin: 'input' }, { email: 'a@example.com', status: 'invalid', mx_records: ['[{"host":""', '"pref":0}]'] }, true);
        expect(nullMx.mx_records).toEqual([]);
        const gmail = toResultItem({ email: 'a@gmail.com', valid: true, origin: 'input' }, { email: 'a@gmail.com', status: 'valid', mx_records: ['gmail-smtp-in.l.google.com', 'alt1.gmail-smtp-in.l.google.com.'] }, true);
        expect(gmail.mx_records).toEqual(['gmail-smtp-in.l.google.com', 'alt1.gmail-smtp-in.l.google.com.']);
    });

    it('reports bad syntax as a free invalid result', () => {
        expect(toSyntaxInvalidItem({ email: 'nope@', valid: false, origin: 'input' })).toEqual({
            email: 'nope@',
            status: 'invalid',
            is_deliverable: false,
            reason: 'invalid_syntax',
            retryable: false,
            charged: false,
        });
    });
});
