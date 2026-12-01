// checking the text fields a form sends. whatever arrives is unknown until it passes here:
// an object in place of text could otherwise be read by Mongo as a query
import { HttpError } from '../middleware/errorHandlers.js';

// "something @ something . something", no spaces. the real test of an address is whether mail arrives
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** a field that may be left empty. missing, null and '' all mean "not given" */
export function optional(value: unknown, field: string, max: number): string | undefined {
    if (value == null) return undefined;
    if (typeof value !== 'string') throw new HttpError(400, `${field} has to be text.`);
    const text = value.trim();
    if (text.length > max) throw new HttpError(400, `${field} has to be ${max} characters at most.`);
    return text || undefined;
}

/** a field that has to be there */
export function required(value: unknown, field: string, max: number): string {
    const text = optional(value, field, max);
    if (text === undefined) throw new HttpError(400, `${field} is missing.`);
    return text;
}
