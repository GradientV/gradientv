// the fields for a client, on my admin page. adding one shows all three. editing one leaves
// the email out: it's what they sign in with, so it doesn't change
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { NewClientBody } from '../../../../shared/portal';
import { BUTTON_STYLES } from '../ui/ButtonLink';
import { useLocale } from '../../context/LocaleContext';
import * as api from '../../api/api';

const INPUT_CLASS = 'mt-1.5 w-full border border-line bg-paper px-3.5 py-2.5 text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/25';

export type ClientFields = Required<NewClientBody>;

type ClientFormProps = {
    /** goes at the front of each field's id, so two of these can be on the page at once */
    idPrefix: string;
    start: ClientFields;
    hasEmail: boolean;
    submitLabel: string;
    sendingLabel: string;
    /** saves it. if it throws, the form stays open with what was typed and says why */
    onSave: (fields: ClientFields) => Promise<void>;
    onCancel: () => void;
};

export default function ClientForm({ idPrefix, start, hasEmail, submitLabel, sendingLabel, onSave, onCancel }: ClientFormProps) {
    const { t } = useLocale();
    const words = t.portal.clients.form;

    const [fields, setFields] = useState(start);
    const [isSending, setIsSending] = useState(false);
    const [error, setError] = useState('');

    const firstField = useRef<HTMLInputElement>(null);
    useEffect(() => firstField.current?.focus(), []);

    function change(name: keyof ClientFields, value: string) {
        setFields((before) => ({ ...before, [name]: value }));
        setError('');
    }

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError('');
        setIsSending(true);
        try {
            // whoever is listening closes this form when it worked, so there's nothing to reset
            await onSave(fields);
        } catch (problem) {
            setError(api.messageOf(problem));
            setIsSending(false);
        }
    }

    return (
        <form onSubmit={handleSubmit} className="mt-5 border border-line bg-paper-bright p-5">
            <div className={`grid gap-5 ${hasEmail ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
                <div>
                    <label htmlFor={`${idPrefix}-name`} className="text-sm font-medium">{words.businessName}</label>
                    <input
                        ref={firstField}
                        id={`${idPrefix}-name`}
                        type="text"
                        required
                        maxLength={120}
                        autoComplete="off"
                        value={fields.businessName}
                        onChange={(event) => change('businessName', event.target.value)}
                        className={INPUT_CLASS}
                    />
                </div>
                {hasEmail && (
                    <div>
                        <label htmlFor={`${idPrefix}-email`} className="text-sm font-medium">{words.email}</label>
                        <input
                            id={`${idPrefix}-email`}
                            type="email"
                            required
                            maxLength={254}
                            autoComplete="off"
                            value={fields.email}
                            onChange={(event) => change('email', event.target.value)}
                            className={INPUT_CLASS}
                        />
                    </div>
                )}
                <div>
                    <label htmlFor={`${idPrefix}-project`} className="text-sm font-medium">{words.vercelProject}</label>
                    <input
                        id={`${idPrefix}-project`}
                        type="text"
                        maxLength={100}
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        aria-describedby={`${idPrefix}-project-hint`}
                        value={fields.vercelProject}
                        onChange={(event) => change('vercelProject', event.target.value)}
                        className={INPUT_CLASS}
                    />
                    <p id={`${idPrefix}-project-hint`} className="mt-1.5 text-sm text-ink-soft">{words.projectHint}</p>
                </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
                <button type="submit" disabled={isSending} className={`${BUTTON_STYLES.base} ${BUTTON_STYLES.solid} cursor-pointer disabled:cursor-default disabled:opacity-60`}>
                    {isSending ? sendingLabel : submitLabel}
                </button>
                <button
                    type="button"
                    onClick={onCancel}
                    disabled={isSending}
                    className="cursor-pointer text-sm font-medium underline decoration-ink/30 underline-offset-4 transition-colors hover:decoration-ink disabled:cursor-default disabled:opacity-60"
                >
                    {words.cancel}
                </button>
                {error && <p role="alert" className="text-sm">{error}</p>}
            </div>
        </form>
    );
}
