// the list of client logins on my admin page, loaded once and shared by the "view as" menu
// and the Clients card. so a client added in the card is in the menu right away, and one
// removed there is gone from it
import { useCallback, useEffect, useState } from 'react';
import type { ClientJSON } from '../../../shared/portal';
import * as api from '../api/api';

type Clients = {
    /** null until the list arrives. the removed ones are in here too, marked isRemoved */
    clients: ClientJSON[] | null;
    error: string;
    /** puts one client in the list, in place of the one with the same id if it's there */
    put: (client: ClientJSON) => void;
};

/** by name, and two with the same name by email. the order the server uses */
function byName(a: ClientJSON, b: ClientJSON): number {
    return a.businessName.localeCompare(b.businessName) || a.email.localeCompare(b.email);
}

export function useClients(): Clients {
    const [clients, setClients] = useState<ClientJSON[] | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let ignore = false;
        api.listClients()
            .then((list) => {
                if (!ignore) setClients(list);
            })
            .catch((problem: unknown) => {
                if (!ignore) setError(api.messageOf(problem));
            });
        return () => { ignore = true; };
    }, []);

    const put = useCallback((client: ClientJSON) => {
        setClients((list) => [...(list ?? []).filter((one) => one.id !== client.id), client].sort(byName));
    }, []);

    return { clients, error, put };
}
