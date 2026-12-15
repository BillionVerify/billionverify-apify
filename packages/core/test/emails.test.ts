import { describe, expect, it } from 'vitest';
import { emailsFromValue, extractEmailsFromText, getField, guessEmailField, looksLikeEmail, normalizeEmail } from '../src/emails.ts';

describe('normalizeEmail', () => {
    it('trims, strips mailto and brackets, lower-cases only the domain', () => {
        expect(normalizeEmail('  mailto:John.Doe@Example.COM ')).toBe('John.Doe@example.com');
        expect(normalizeEmail('<jane@acme.io>,')).toBe('jane@acme.io');
        expect(normalizeEmail('"bob@x.org"')).toBe('bob@x.org');
    });
});

describe('looksLikeEmail', () => {
    it('separates addresses from junk', () => {
        expect(looksLikeEmail('a@b.co')).toBe(true);
        expect(looksLikeEmail('a@b')).toBe(false);
        expect(looksLikeEmail('a b@c.com')).toBe(false);
        expect(looksLikeEmail('@c.com')).toBe(false);
    });
});

describe('emailsFromValue', () => {
    it('handles strings, separators, arrays and scraper objects; drops tokens without @', () => {
        expect(emailsFromValue('a@x.com, b@y.com;c@z.com\nd@w.com')).toEqual(['a@x.com', 'b@y.com', 'c@z.com', 'd@w.com']);
        expect(emailsFromValue(['a@x.com', ['b@y.com']])).toEqual(['a@x.com', 'b@y.com']);
        expect(emailsFromValue([{ value: 'a@x.com', type: 'work' }, { email: 'b@y.com' }])).toEqual(['a@x.com', 'b@y.com']);
        expect(emailsFromValue('John Doe <john@acme.com>')).toEqual(['john@acme.com']);
        expect(emailsFromValue('N/A')).toEqual([]);
        expect(emailsFromValue(null)).toEqual([]);
        expect(emailsFromValue(42)).toEqual([]);
    });
});

describe('extractEmailsFromText', () => {
    it('finds every address in free text', () => {
        expect(extractEmailsFromText('Contact sales@acme.com or Jane <jane.doe@Acme.com>.')).toEqual(['sales@acme.com', 'jane.doe@acme.com']);
    });
});

describe('guessEmailField', () => {
    it('prefers the requested field, case-insensitively, then common names', () => {
        expect(guessEmailField(['Name', 'Work Email'], 'work email')).toBe('Work Email');
        expect(guessEmailField(['Name', 'E-mail Address'])).toBe('E-mail Address');
        expect(guessEmailField(['name', 'emails'])).toBe('emails');
        expect(guessEmailField(['name', 'phone'])).toBeUndefined();
    });
});

describe('getField', () => {
    it('reads dot paths', () => {
        expect(getField({ contact: { email: 'a@b.com' } }, 'contact.email')).toBe('a@b.com');
        expect(getField({ contact: null }, 'contact.email')).toBeUndefined();
    });
});

