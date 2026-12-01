// the menu at the top of my admin page: my own inbox, or one of my clients.
// picking a client shows their portal the way they see it (PortalView does that part).
//
// the list is every client login that hasn't been removed. two logins can have the
// same business name, so each one shows its email too, and whether the invite was used
import type { ClientJSON } from '../../../../shared/portal';
import { useLocale } from '../../context/LocaleContext';

type ClientPickerProps = {
    /** every client (hooks/useClients.ts), or null until the list arrives */
    clients: ClientJSON[] | null;
    error: string;
    /** the client being looked at, or null for my inbox */
    client: ClientJSON | null;
    /** gets the client that was chosen, or null for my inbox */
    onPick: (client: ClientJSON | null) => void;
};

export default function ClientPicker({ clients, error, client, onPick }: ClientPickerProps) {
    const { t } = useLocale();
    const words = t.portal.viewAs;

    const active = (clients ?? []).filter((one) => !one.isRemoved);

    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <label htmlFor="view-as" className="text-sm font-medium">{words.label}</label>
            <select
                id="view-as"
                value={client?.id ?? ''}
                onChange={(event) => onPick(active.find((one) => one.id === event.target.value) ?? null)}
                className="max-w-full cursor-pointer border border-line bg-paper-bright px-3.5 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
            >
                <option value="">{words.mine}</option>
                {active.map((one) => (
                    <option key={one.id} value={one.id}>
                        {one.businessName} ({one.email}){one.hasSignedUp ? '' : `, ${words.notSignedUp}`}
                    </option>
                ))}
            </select>
            {error && <p role="alert" className="text-sm">{error}</p>}
        </div>
    );
}
