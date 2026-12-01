// the link that lets a client pick a password, and the email that goes with it.
// the server hands the token over once, and these two are built from it in the browser
import { pagePath } from './pages';

/**
 * @param origin the site's address, like 'https://gradientv.com'
 * the token goes after a #, which browsers keep to themselves. it's never part of a request, so it can't end up in a log
 */
export function inviteLink(origin: string, token: string): string {
    return `${origin}${pagePath('setPassword')}#${token}`;
}

/** a mailto: link that opens my own email app with the message already written */
export function mailtoLink(email: string, subject: string, body: string): string {
    // encodeURIComponent and not URLSearchParams: email apps show its + signs instead of spaces
    return `mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
