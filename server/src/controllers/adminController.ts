// the controllers only i can use. all of it runs behind requireAuth and then requireAdmin
import type { Request, Response } from 'express';
import type { ClientJSON, NewInviteJSON } from '../../../shared/portal.js';
import { toClientJSON } from '../dto/accountDTO.js';
import { Account, type AccountDocument } from '../models/Account.js';
import * as clients from '../services/clients.js';

type ById = Request<{ id: string }>;

/** GET /api/admin/clients -> every client login by name, the removed ones too (each says so) */
export async function listClients(_req: Request, res: Response<ClientJSON[]>): Promise<void> {
    const accounts = await Account.find({ role: 'client' }).sort('businessName email').lean();
    const holdings = await clients.holdingsOf(accounts);
    res.json(accounts.map((account) => toClientJSON(account, holdings(account))));
}

/** POST /api/admin/clients { businessName, email, vercelProject? } -> the new client, and the token for their link */
export async function addClient(req: Request, res: Response<NewInviteJSON>): Promise<void> {
    const details = clients.cleanClient((req.body ?? {}) as Record<string, unknown>);
    const { account, token } = await clients.addClient(details);
    res.status(201).json({ client: await toJSON(account), token });
}

/** PATCH /api/admin/clients/:id { businessName?, vercelProject? } -> the client with the changes */
export async function updateClient(req: ById, res: Response<ClientJSON>): Promise<void> {
    const changes = clients.cleanChanges((req.body ?? {}) as Record<string, unknown>);
    res.json(await toJSON(await clients.updateClient(req.params.id, changes)));
}

/** POST /api/admin/clients/:id/invite -> the client, and the token for a fresh link */
export async function renewInvite(req: ById, res: Response<NewInviteJSON>): Promise<void> {
    const { account, token } = await clients.renewInvite(req.params.id);
    res.json({ client: await toJSON(account), token });
}

/** DELETE /api/admin/clients/:id -> the client, now removed. nothing is erased (see services/clients.ts) */
export async function removeClient(req: ById, res: Response<ClientJSON>): Promise<void> {
    res.json(await toJSON(await clients.removeClient(req.params.id)));
}

/** POST /api/admin/clients/:id/restore -> the client, back */
export async function restoreClient(req: ById, res: Response<ClientJSON>): Promise<void> {
    res.json(await toJSON(await clients.restoreClient(req.params.id)));
}

// -------------------- helpers --------------------
async function toJSON(account: AccountDocument): Promise<ClientJSON> {
    const holdings = await clients.holdingsOf([account]);
    return toClientJSON(account, holdings(account));
}
