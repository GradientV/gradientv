// the Clients card on my admin page: everyone who can sign in, with a form to add one, a
// way to edit or remove each, and a fresh link for one who needs it. removed clients are
// folded up at the bottom, and can be restored from there.
// a client's browser can't use any of this even if it tried, the server checks the role (requireAdmin)
import { useState } from 'react';
import type { ClientJSON, NewInviteJSON } from '../../../../shared/portal';
import { BUTTON_STYLES } from '../ui/ButtonLink';
import { useLocale } from '../../context/LocaleContext';
import * as api from '../../api/api';
import ClientForm, { type ClientFields } from './ClientForm';
import InvitePanel from './InvitePanel';
import { shortDate } from './StatusBadge';

const LINK_CLASS = 'cursor-pointer text-sm font-medium underline decoration-ink/30 underline-offset-4 transition-colors hover:decoration-ink disabled:cursor-default disabled:opacity-60';

const EMPTY: ClientFields = { businessName: '', email: '', vercelProject: '' };

type ClientManagerProps = {
    /** null until the list arrives */
    clients: ClientJSON[] | null;
    loadError: string;
    /** gets a client that was added or changed */
    onChange: (client: ClientJSON) => void;
};

export default function ClientManager({ clients, loadError, onChange }: ClientManagerProps) {
    const { t } = useLocale();
    const words = t.portal.clients;

    const [isAdding, setIsAdding] = useState(false);
    const [editingId, setEditingId] = useState('');       // the client i pressed Edit on
    const [busyId, setBusyId] = useState('');             // the client whose button is being worked on
    const [confirmingId, setConfirmingId] = useState(''); // the client i pressed Remove on
    const [invite, setInvite] = useState<NewInviteJSON | null>(null); // the link that was just made
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    // when the card was opened. links last days, so a minute here or there changes nothing
    const [now] = useState(() => Date.now());

    const active = (clients ?? []).filter((client) => !client.isRemoved);
    const removed = (clients ?? []).filter((client) => client.isRemoved);

    function startOver() {
        setError('');
        setNotice('');
        setConfirmingId('');
        setEditingId('');
    }

    async function handleAdd(fields: ClientFields) {
        startOver();
        const made = await api.addClient(fields);
        onChange(made.client);
        setInvite(made);
        setIsAdding(false);
    }

    async function handleEdit(client: ClientJSON, { businessName, vercelProject }: ClientFields) {
        onChange(await api.updateClient(client.id, { businessName, vercelProject }));
        setEditingId('');
    }

    /** runs one of the row buttons, with everything around it they share */
    async function run(client: ClientJSON, action: () => Promise<void>) {
        startOver();
        setBusyId(client.id);
        try {
            await action();
        } catch (problem) {
            setError(`${client.businessName}: ${api.messageOf(problem)}`);
        } finally {
            setBusyId('');
        }
    }

    const handleNewLink = (client: ClientJSON) => run(client, async () => {
        const made = await api.renewInvite(client.id);
        onChange(made.client);
        setInvite(made);
    });

    const handleRemove = (client: ClientJSON) => run(client, async () => {
        onChange(await api.removeClient(client.id));
        if (invite?.client.id === client.id) setInvite(null);
        setNotice(words.removedNotice(client.businessName, client.email));
    });

    const handleRestore = (client: ClientJSON) => run(client, async () => {
        onChange(await api.restoreClient(client.id));
        setNotice(words.restoredNotice(client.businessName, client.email));
    });

    /** where their sign-in stands: 'Signed up', or how their link is doing */
    function signInLine(client: ClientJSON): string {
        const until = client.inviteExpiresAt;
        if (until === null) return client.hasSignedUp ? words.signedUp : words.noLink;
        const isOver = new Date(until).getTime() <= now;
        if (client.hasSignedUp) return isOver ? words.signedUp : `${words.signedUp}. ${words.newLinkUntil} ${shortDate(until)}`;
        return isOver ? `${words.linkExpired} ${shortDate(until)}` : `${words.linkUntil} ${shortDate(until)}`;
    }

    /** what their login holds. it's how to tell the real one of two that look alike */
    function holdsLine({ holds, siteSendsData, vercelProject }: ClientJSON): string {
        const parts = [
            words.requests(holds.requests),
            ...(holds.assessments > 0 ? [words.assessments(holds.assessments)] : []),
            ...(holds.subscribers > 0 ? [words.subscribers(holds.subscribers)] : []),
            ...(siteSendsData ? [words.siteSendsData] : []),
            vercelProject ? `${words.statsFrom} ${vercelProject}` : words.noStats
        ];
        return parts.join(', ');
    }

    const who = (client: ClientJSON) => `${client.businessName}, ${client.email}`;

    return (
        <section className="border border-line bg-paper-bright p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <h2 className="display-md">{words.heading}</h2>
                {!isAdding && clients !== null && (
                    <button
                        type="button"
                        onClick={() => { startOver(); setIsAdding(true); }}
                        className={`${BUTTON_STYLES.base} ${BUTTON_STYLES.solid} cursor-pointer`}
                    >
                        {words.add}
                    </button>
                )}
            </div>
            <p className="mt-2 text-ink-soft">{words.intro}</p>

            {isAdding && (
                <ClientForm
                    idPrefix="client"
                    start={EMPTY}
                    hasEmail
                    submitLabel={words.form.submit}
                    sendingLabel={words.form.sending}
                    onSave={handleAdd}
                    onCancel={() => setIsAdding(false)}
                />
            )}

            {(error || loadError) && <p role="alert" className="mt-4 border border-line bg-paper px-4 py-3 text-sm">{error || loadError}</p>}
            {notice && <p role="status" className="mt-4 border border-line bg-paper px-4 py-3 text-sm">{notice}</p>}
            {clients === null && !loadError && <p role="status" className="mt-4 text-ink-soft">{words.loading}</p>}
            {clients !== null && active.length === 0 && <p className="mt-4 text-ink-soft">{words.empty}</p>}

            {/* ---------- everyone who can sign in ---------- */}
            {active.length > 0 && (
                <ul className="mt-4 divide-y divide-line">
                    {active.map((client) => (
                        <li key={client.id} className="py-5">
                            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                                <div className="min-w-0">
                                    <p>
                                        <span className="font-medium">{client.businessName}</span>{' '}
                                        <span className="ml-1 text-sm break-all text-ink-soft">{client.email}</span>
                                    </p>
                                    <p className="mt-0.5 text-sm text-ink-soft">{signInLine(client)}</p>
                                    <p className="text-sm text-ink-soft">{holdsLine(client)}</p>
                                </div>
                                <div className="flex shrink-0 gap-5">
                                    <button
                                        type="button"
                                        disabled={busyId !== ''}
                                        aria-expanded={editingId === client.id}
                                        aria-label={`${words.edit}: ${who(client)}`}
                                        onClick={() => { startOver(); setEditingId(editingId === client.id ? '' : client.id); }}
                                        className={LINK_CLASS}
                                    >
                                        {words.edit}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={busyId !== ''}
                                        aria-label={`${words.newLink}: ${who(client)}`}
                                        onClick={() => handleNewLink(client)}
                                        className={LINK_CLASS}
                                    >
                                        {words.newLink}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={busyId !== ''}
                                        aria-expanded={confirmingId === client.id}
                                        aria-label={`${words.remove}: ${who(client)}`}
                                        onClick={() => { startOver(); setConfirmingId(confirmingId === client.id ? '' : client.id); }}
                                        className={LINK_CLASS}
                                    >
                                        {words.remove}
                                    </button>
                                </div>
                            </div>

                            {editingId === client.id && (
                                <ClientForm
                                    idPrefix="client-edit"
                                    start={{ businessName: client.businessName, email: client.email, vercelProject: client.vercelProject ?? '' }}
                                    hasEmail={false}
                                    submitLabel={words.form.save}
                                    sendingLabel={words.form.saving}
                                    onSave={(fields) => handleEdit(client, fields)}
                                    onCancel={() => setEditingId('')}
                                />
                            )}

                            {confirmingId === client.id && (
                                <div className="mt-4 border border-ink/40 bg-paper p-4 sm:p-5">
                                    <div role="alert" className="max-w-[70ch] text-sm">
                                        <p>
                                            {words.confirm.remove} <strong className="font-medium">{client.businessName}</strong> (<span className="break-all">{client.email}</span>)?{' '}
                                            {words.confirm.what}
                                        </p>
                                        {/* the one thing a restore can't bring back: what their site would have sent meanwhile */}
                                        {client.siteSendsData && <p className="mt-2 font-medium">{words.confirm.siteWarning}</p>}
                                    </div>
                                    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                                        <button
                                            type="button"
                                            disabled={busyId !== ''}
                                            onClick={() => handleRemove(client)}
                                            className={`${BUTTON_STYLES.base} ${BUTTON_STYLES.solid} cursor-pointer disabled:cursor-default disabled:opacity-60`}
                                        >
                                            {busyId === client.id ? words.confirm.removing : words.confirm.yes}
                                        </button>
                                        <button type="button" disabled={busyId !== ''} onClick={() => setConfirmingId('')} className={LINK_CLASS}>{words.confirm.no}</button>
                                    </div>
                                </div>
                            )}

                            {invite?.client.id === client.id && <InvitePanel invite={invite} onClose={() => setInvite(null)} />}
                        </li>
                    ))}
                </ul>
            )}

            {/* ---------- the removed ones ---------- */}
            {removed.length > 0 && (
                <details className="mt-4 border-t border-line pt-5">
                    <summary className="cursor-pointer text-sm font-medium">{words.removedHeading} ({removed.length})</summary>
                    <ul className="mt-2 divide-y divide-line">
                        {removed.map((client) => (
                            <li key={client.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-4">
                                <div className="min-w-0 text-ink-soft">
                                    <p>
                                        <span className="font-medium">{client.businessName}</span>{' '}
                                        <span className="ml-1 text-sm break-all">{client.email}</span>
                                    </p>
                                    <p className="text-sm">{holdsLine(client)}</p>
                                </div>
                                <button
                                    type="button"
                                    disabled={busyId !== ''}
                                    aria-label={`${words.restore}: ${who(client)}`}
                                    onClick={() => handleRestore(client)}
                                    className={LINK_CLASS}
                                >
                                    {words.restore}
                                </button>
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </section>
    );
}
