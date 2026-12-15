/**
 * Reads email rows from a file at a public URL: CSV, TSV, TXT or XLSX.
 * Google Sheets share links are rewritten to their CSV export URL.
 */
import { parse } from 'csv-parse/sync';
import { readSheet } from 'read-excel-file/node';
import { emailsFromValue, extractEmailsFromText, guessEmailField } from './emails.ts';

export interface FileRow {
    email: string;
    /** The original row (header -> value). Absent for plain text files. */
    source?: Record<string, unknown>;
}

export type FileKind = 'csv' | 'tsv' | 'xlsx' | 'txt';

export const MAX_FILE_BYTES = 200 * 1024 * 1024;

/** Rewrites a Google Sheets edit/share link to its CSV export link. */
export function toDownloadUrl(url: string): string {
    const match = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(url.trim());
    if (!match) return url.trim();
    if (/\/export\?/.test(url) || /\/pub\?.*output=csv/.test(url)) return url.trim();
    const gid = /[#?&]gid=(\d+)/.exec(url)?.[1];
    return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
}

export function detectKind(buffer: Buffer, url: string, contentType?: string | null): FileKind {
    // XLSX is a ZIP archive.
    if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) return 'xlsx';
    const type = (contentType ?? '').toLowerCase();
    const path = url.split(/[?#]/)[0]!.toLowerCase();
    if (type.includes('tab-separated') || path.endsWith('.tsv')) return 'tsv';
    if (type.includes('csv') || path.endsWith('.csv') || /format=csv|output=csv/.test(url)) return 'csv';
    if (path.endsWith('.txt')) return 'txt';
    // Unknown text: treat as CSV when the first line looks like a header with separators.
    const firstLine = buffer.subarray(0, 4096).toString('utf8').split(/\r?\n/)[0] ?? '';
    if (firstLine.includes('\t')) return 'tsv';
    if (firstLine.includes(',') || firstLine.includes(';')) return 'csv';
    return 'txt';
}

/** Parses a downloaded file into email rows, keeping each original row. */
export async function parseEmailFile(buffer: Buffer, kind: FileKind, emailField?: string): Promise<FileRow[]> {
    if (kind === 'txt') return extractEmailsFromText(stripBom(buffer.toString('utf8'))).map((email) => ({ email }));
    const table = kind === 'xlsx' ? await xlsxTable(buffer) : delimitedTable(stripBom(buffer.toString('utf8')), kind);
    return rowsFromTable(table, emailField);
}

/** Converts a table (first row = header) to rows. Falls back to scanning cells when no email column exists. */
export function rowsFromTable(table: string[][], emailField?: string): FileRow[] {
    if (table.length === 0) return [];
    const header = table[0]!.map((cell) => String(cell ?? '').trim());
    const column = guessEmailField(header, emailField);
    const headerHasEmail = header.some((cell) => cell.includes('@'));
    if (column === undefined || headerHasEmail) {
        // No header row: every cell that contains an address counts.
        return table.flatMap((row) => row.flatMap((cell) => extractEmailsFromText(String(cell ?? ''))).map((email) => ({ email })));
    }
    const index = header.indexOf(column);
    const rows: FileRow[] = [];
    for (const row of table.slice(1)) {
        const source: Record<string, unknown> = {};
        header.forEach((name, i) => {
            source[name || `column_${i + 1}`] = row[i] ?? '';
        });
        for (const email of emailsFromValue(String(row[index] ?? ''))) rows.push({ email, source });
    }
    return rows;
}

function delimitedTable(text: string, kind: 'csv' | 'tsv'): string[][] {
    const firstLine = text.split(/\r?\n/)[0] ?? '';
    const delimiter = kind === 'tsv' ? '\t' : firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
    return parse(text, {
        delimiter,
        relax_column_count: true,
        relax_quotes: true,
        skip_empty_lines: true,
        trim: true,
    }) as string[][];
}

async function xlsxTable(buffer: Buffer): Promise<string[][]> {
    // First sheet only.
    const rows = await readSheet(buffer);
    return rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : cell instanceof Date ? cell.toISOString() : String(cell))));
}

function stripBom(text: string): string {
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Downloads a file with a size cap. */
export async function downloadFile(url: string, fetchImpl: typeof fetch = fetch): Promise<{ buffer: Buffer; contentType: string | null; url: string }> {
    const downloadUrl = toDownloadUrl(url);
    const response = await fetchImpl(downloadUrl, { redirect: 'follow', signal: AbortSignal.timeout(300_000) });
    if (!response.ok) throw new Error(`Could not download the file (HTTP ${response.status}). Make sure the link is public.`);
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > MAX_FILE_BYTES) throw new Error('The file is larger than 200 MB. Split it into smaller files.');
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_FILE_BYTES) throw new Error('The file is larger than 200 MB. Split it into smaller files.');
    const contentType = response.headers.get('content-type');
    if (contentType?.includes('text/html') && /docs\.google\.com/.test(downloadUrl)) {
        throw new Error('Google Sheets returned a sign-in page. Share the sheet as "Anyone with the link can view".');
    }
    return { buffer, contentType, url: downloadUrl };
}
