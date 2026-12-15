import writeXlsxFile from 'write-excel-file/node';
import { describe, expect, it } from 'vitest';
import { detectKind, downloadFile, parseEmailFile, toDownloadUrl } from '../src/files.ts';

describe('toDownloadUrl', () => {
    it('rewrites Google Sheets links to CSV export and keeps the sheet tab', () => {
        expect(toDownloadUrl('https://docs.google.com/spreadsheets/d/AbC_123/edit#gid=456')).toBe(
            'https://docs.google.com/spreadsheets/d/AbC_123/export?format=csv&gid=456',
        );
        expect(toDownloadUrl('https://docs.google.com/spreadsheets/d/AbC_123/edit?usp=sharing')).toBe('https://docs.google.com/spreadsheets/d/AbC_123/export?format=csv');
        expect(toDownloadUrl('https://example.com/list.csv')).toBe('https://example.com/list.csv');
    });
});

describe('detectKind', () => {
    const text = (value: string) => Buffer.from(value);
    it('uses magic bytes, content type, extension and content', () => {
        expect(detectKind(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0]), 'https://x/file')).toBe('xlsx');
        expect(detectKind(text('a\tb'), 'https://x/list.tsv')).toBe('tsv');
        expect(detectKind(text('email'), 'https://x/data', 'text/csv; charset=utf-8')).toBe('csv');
        expect(detectKind(text('a@b.com\nc@d.com'), 'https://x/list.txt')).toBe('txt');
        expect(detectKind(text('name;email\nA;a@b.com'), 'https://x/download')).toBe('csv');
        expect(detectKind(text('a@b.com\nc@d.com'), 'https://x/download')).toBe('txt');
    });
});

describe('parseEmailFile', () => {
    it('reads the email column of a CSV and keeps each row', async () => {
        const csv = '﻿Name,Email Address,Company\nJane,jane@acme.com,Acme\nBob,"bob@x.org, bob2@x.org",X\nNo email,,Y\n';
        const rows = await parseEmailFile(Buffer.from(csv), 'csv');
        expect(rows.map((row) => row.email)).toEqual(['jane@acme.com', 'bob@x.org', 'bob2@x.org']);
        expect(rows[0]!.source).toEqual({ Name: 'Jane', 'Email Address': 'jane@acme.com', Company: 'Acme' });
    });

    it('detects semicolon CSVs and honours an explicit column', async () => {
        const csv = 'work;personal\na@acme.com;a@gmail.com\n';
        expect((await parseEmailFile(Buffer.from(csv), 'csv', 'personal')).map((row) => row.email)).toEqual(['a@gmail.com']);
    });

    it('scans every cell when there is no header', async () => {
        const csv = 'a@x.com,Jane\nb@y.com,Bob\n';
        expect((await parseEmailFile(Buffer.from(csv), 'csv')).map((row) => row.email)).toEqual(['a@x.com', 'b@y.com']);
    });

    it('reads TSV and TXT', async () => {
        expect((await parseEmailFile(Buffer.from('email\tname\na@x.com\tA\n'), 'tsv')).map((row) => row.email)).toEqual(['a@x.com']);
        expect((await parseEmailFile(Buffer.from('a@x.com\nnoise b@y.com\n'), 'txt')).map((row) => row.email)).toEqual(['a@x.com', 'b@y.com']);
    });

    it('reads the first sheet of an XLSX file', async () => {
        const buffer = await writeXlsxFile([
            [{ value: 'Name' }, { value: 'Email' }],
            [{ value: 'Jane' }, { value: 'jane@acme.com' }],
            [{ value: 'Bob' }, { value: 'bob@x.org' }],
        ]).toBuffer();
        const rows = await parseEmailFile(buffer, detectKind(buffer, 'https://x/leads.xlsx'));
        expect(rows.map((row) => row.email)).toEqual(['jane@acme.com', 'bob@x.org']);
        expect(rows[1]!.source).toEqual({ Name: 'Bob', Email: 'bob@x.org' });
    });
});

describe('downloadFile', () => {
    it('fails with a clear message on HTTP errors and Google sign-in pages', async () => {
        const notFound = (async () => new Response('nope', { status: 404 })) as typeof fetch;
        await expect(downloadFile('https://x/list.csv', notFound)).rejects.toThrow('HTTP 404');
        const signIn = (async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })) as typeof fetch;
        await expect(downloadFile('https://docs.google.com/spreadsheets/d/abc/edit', signIn)).rejects.toThrow('Anyone with the link');
    });
});
