// a link that was just made for a client, with two ways to get it to them: copy it, or open
// an email with it already written. this is the only time it's shown. the server keeps no
// copy, so once this closes the way to get one is to make another
import { useEffect, useRef, useState } from 'react';
import type { NewInviteJSON } from '../../../../shared/portal';
import { BUTTON_STYLES } from '../ui/ButtonLink';
import { useLocale } from '../../context/LocaleContext';
import { inviteLink, mailtoLink } from '../../data/invite';
import { shortDate } from './StatusBadge';

type InvitePanelProps = {
    invite: NewInviteJSON;
    onClose: () => void;
};

export default function InvitePanel({ invite, onClose }: InvitePanelProps) {
    const { t } = useLocale();
    const words = t.portal.clients.link;
    const { client, token } = invite;

    const box = useRef<HTMLDivElement>(null);
    const field = useRef<HTMLInputElement>(null);
    // { text, isError }, what the copy button has to say
    const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

    // the list can be long, and the new client lands wherever their name puts them. bring this into view
    useEffect(() => {
        box.current?.focus();
        box.current?.scrollIntoView({ block: 'nearest' });
    }, [token]);

    const link = inviteLink(window.location.origin, token);
    const until = client.inviteExpiresAt ? shortDate(client.inviteExpiresAt) : '';

    async function handleCopy() {
        try {
            await navigator.clipboard.writeText(link);
            setNotice({ text: words.copied, isError: false });
        } catch {
            // some browsers only allow copying on https, or after the user says yes. select it, so it's one key away
            field.current?.select();
            setNotice({ text: words.copyFailed, isError: true });
        }
    }

    return (
        <div ref={box} role="group" tabIndex={-1} aria-label={`${words.label}: ${client.businessName}`} className="mt-4 border border-ink/40 bg-paper p-4 sm:p-5">
            <p className="text-sm">
                {words.sendTo} <strong className="font-medium break-all">{client.email}</strong>. {words.worksUntil} {until}. {words.onlyTime}
            </p>
            <input
                ref={field}
                type="text"
                readOnly
                aria-label={words.label}
                value={link}
                onFocus={(event) => event.target.select()}
                className="mt-3 w-full border border-line bg-paper-bright px-3.5 py-2.5 font-mono text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
            />
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
                <button type="button" onClick={handleCopy} className={`${BUTTON_STYLES.base} ${BUTTON_STYLES.solid} cursor-pointer`}>
                    {words.copy}
                </button>
                <a
                    href={mailtoLink(client.email, words.subject, words.body(client.businessName, link, until))}
                    className="text-sm font-medium underline decoration-ink/30 underline-offset-4 transition-colors hover:decoration-ink"
                >
                    {words.email}
                </a>
                <button
                    type="button"
                    onClick={onClose}
                    className="cursor-pointer text-sm font-medium underline decoration-ink/30 underline-offset-4 transition-colors hover:decoration-ink"
                >
                    {words.done}
                </button>
                {notice && <p role={notice.isError ? 'alert' : 'status'} className="text-sm">{notice.text}</p>}
            </div>
        </div>
    );
}
