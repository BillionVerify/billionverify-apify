/** Email helpers. */

// Deliberately loose: the API is the authority on syntax. This only separates
// strings that cannot be an address at all (no "@", spaces, empty parts).
const EMAIL_SHAPE = /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]+$/;
const EMAIL_IN_TEXT = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Trims, strips `mailto:` and surrounding brackets/quotes, lower-cases the domain. */
export function normalizeEmail(raw: string): string {
    let value = raw.trim().replace(/^mailto:/i, '');
    value = value.replace(/^[<"'(\s]+|[>"')\s.,;]+$/g, '');
    const at = value.lastIndexOf('@');
    if (at <= 0) return value;
    return `${value.slice(0, at)}@${value.slice(at + 1).toLowerCase()}`;
}

export function looksLikeEmail(value: string): boolean {
    return EMAIL_SHAPE.test(value);
}

/** Case-insensitive key used for de-duplication. */
export function emailKey(email: string): string {
    return email.toLowerCase();
}

/** Finds every email-looking substring in free text. */
export function extractEmailsFromText(text: string): string[] {
    return (text.match(EMAIL_IN_TEXT) ?? []).map(normalizeEmail);
}

/**
 * Turns a field value into candidate emails. Accepts a string (one address or
 * several separated by commas, semicolons, spaces or new lines), an array of
 * such values, or an object with an `email`/`value` property (common in
 * scraper output, e.g. `[{ value: "a@b.com", type: "work" }]`). Tokens without
 * an "@" (names, "N/A") are dropped.
 */
export function emailsFromValue(value: unknown): string[] {
    if (value === null || value === undefined) return [];
    if (Array.isArray(value)) return value.flatMap(emailsFromValue);
    if (typeof value === 'object') {
        const record = value as Record<string, unknown>;
        return emailsFromValue(record.email ?? record.value ?? record.address);
    }
    if (typeof value !== 'string') return [];
    return value
        .split(/[\s,;|]+/)
        .map(normalizeEmail)
        .filter((part) => part.includes('@'));
}

/** Reads a possibly nested field (`contact.email`) from a record. */
export function getField(record: Record<string, unknown>, path: string): unknown {
    let current: unknown = record;
    for (const part of path.split('.')) {
        if (current === null || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
}

/** Picks the most likely email column from a header row. */
export function guessEmailField(fields: string[], preferred?: string): string | undefined {
    if (preferred) {
        const exact = fields.find((field) => field === preferred);
        if (exact !== undefined) return exact;
        const insensitive = fields.find((field) => field.trim().toLowerCase() === preferred.trim().toLowerCase());
        if (insensitive !== undefined) return insensitive;
    }
    const normalized = fields.map((field) => ({ field, name: field.trim().toLowerCase().replace(/[\s_-]+/g, '') }));
    return (
        normalized.find(({ name }) => name === 'email' || name === 'emailaddress' || name === 'email(s)' || name === 'emails')?.field ??
        normalized.find(({ name }) => name.includes('email') || name.includes('e-mail') || name.includes('mail'))?.field
    );
}
