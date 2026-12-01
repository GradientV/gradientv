// the link a new client gets, and the email it's sent in
import { describe, expect, it } from 'vitest';
import { inviteLink, mailtoLink } from './invite';

describe('inviteLink', () => {
    it('points at the set-password page, with the token after the # so it is never sent to a server', () => {
        const link = inviteLink('https://gradientv.com', 'abc-123_XYZ');
        expect(link).toBe('https://gradientv.com/set-password#abc-123_XYZ');

        const { pathname, search, hash } = new URL(link);
        expect(pathname + search).not.toContain('abc-123_XYZ');
        // SetPasswordView reads it back by taking everything after the #
        expect(hash.slice(1)).toBe('abc-123_XYZ');
    });
});

describe('mailtoLink', () => {
    it('keeps the whole message, line breaks and the link included', () => {
        const body = 'Hi!\n\nYour link: https://gradientv.com/set-password#abc&def\n\n50% done + more';
        const url = new URL(mailtoLink('owner@example.com', 'Your portal & you', body));
        expect(url.pathname).toBe('owner@example.com');
        // read the way an email app does: split on &, then undo the percent signs
        const parts = new Map(url.search.slice(1).split('&').map((part) => {
            const [name, value] = part.split('=');
            return [name, decodeURIComponent(value)] as const;
        }));
        expect(parts.get('subject')).toBe('Your portal & you');
        expect(parts.get('body')).toBe(body);
    });

    it("can't be made to add a Bcc by an odd address", () => {
        const link = mailtoLink('owner@example.com?bcc=someone@example.net', 'Hi', 'Hello');
        expect(link).not.toContain('?bcc=');
        expect(link.match(/\?/g)).toHaveLength(1);
    });
});
