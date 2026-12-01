// what i can do to a client's login from the admin page: add one, edit one, make a fresh
// link for one, remove one, and bring a removed one back. adminController.ts uses these.
//
// removing erases nothing. the login gets a date in removedAt, and from then on nothing
// finds it (NOT_REMOVED, models/Account.ts): they can't sign in, their site's key stops
// working, and they're gone from my menus. restoring clears the date and it's all back.
// two logins can look alike, and only one of them may hold a client's data, so a wrong
// click has to be something that can be taken back
import type { Aggregate, PipelineStage, Types } from 'mongoose';
import { Account, NOT_REMOVED, type AccountDocument } from '../models/Account.js';
import { AssessmentResult } from '../models/AssessmentResult.js';
import { ChangeRequest } from '../models/ChangeRequest.js';
import { Session } from '../models/Session.js';
import { Subscriber } from '../models/Subscriber.js';
import { HttpError } from '../middleware/errorHandlers.js';
import { putInviteOn } from './accounts.js';
import { EMAIL_PATTERN, optional, required } from './fields.js';

const NAME_MAX = 120;
const EMAIL_MAX = 254;
const PROJECT_MAX = 100;
// what Vercel allows in a project's name (or its id, which has capitals in it)
const PROJECT_PATTERN = /^[A-Za-z0-9._-]+$/;
const DUPLICATE_KEY = 11000;

/** a new client after the checks */
export type CleanClient = { businessName: string; email: string; vercelProject: string | null };

/** Checks what the "Add client" form sent. Throws a 400 that says what is wrong with it. */
export function cleanClient(body: Record<string, unknown>): CleanClient {
    const businessName = required(body.businessName, 'The business name', NAME_MAX);
    const email = required(body.email, 'The email', EMAIL_MAX).toLowerCase();
    if (!EMAIL_PATTERN.test(email)) throw new HttpError(400, 'That is not an email address.');

    return { businessName, email, vercelProject: cleanProject(body.vercelProject) };
}

/** what can be changed about a client. the email can't: it's what they sign in with */
export type ClientChanges = Partial<Pick<CleanClient, 'businessName' | 'vercelProject'>>;

/** Checks what the edit form sent. A field that wasn't sent is left as it is. */
export function cleanChanges(body: Record<string, unknown>): ClientChanges {
    return {
        ...(body.businessName !== undefined && { businessName: required(body.businessName, 'The business name', NAME_MAX) }),
        ...(body.vercelProject !== undefined && { vercelProject: cleanProject(body.vercelProject) })
    };
}

/** '' means their site has no project to read stats from */
function cleanProject(value: unknown): string | null {
    const project = optional(value, 'The Vercel project', PROJECT_MAX) ?? null;
    if (project !== null && !PROJECT_PATTERN.test(project)) {
        throw new HttpError(400, 'The Vercel project is its name on Vercel: letters, numbers and dashes, no spaces.');
    }
    return project;
}

/** an account and the token of the link that was just made for it. the token is saved nowhere */
export type Invited = { account: AccountDocument; token: string };

/**
 * Makes a login for a new client, and its first link.
 * An email that already has one is turned down instead of quietly changing that login.
 */
export async function addClient(details: CleanClient): Promise<Invited> {
    await assertEmailIsFree(details.email);

    // the role is never read from what was sent. this only ever makes clients
    const account = new Account({ ...details, role: 'client' });
    const token = putInviteOn(account);
    try {
        await account.save();
    } catch (error) {
        // the same email added twice at the same instant: the database lets one through, the other lands here
        if (isDuplicate(error)) await assertEmailIsFree(details.email);
        throw error;
    }
    return { account, token };
}

/** Fixes a client's name or Vercel project. */
export async function updateClient(id: string, changes: ClientChanges): Promise<AccountDocument> {
    const account = await findClient(id);
    account.set(changes);
    await account.save();
    return account;
}

/** A fresh link for a client who lost theirs, let it run out, or forgot their password. Any earlier link stops working. */
export async function renewInvite(id: string): Promise<Invited> {
    const account = await findClient(id);
    const token = putInviteOn(account);
    await account.save();
    return { account, token };
}

/** Removes a client: signed out everywhere, and nothing lets them back in until they're restored. */
export async function removeClient(id: string): Promise<AccountDocument> {
    const account = await findClient(id);
    account.removedAt = new Date();
    // a link still waiting is void for good. the password and the site key stay, for if they're restored
    account.inviteHash = null;
    account.inviteExpiresAt = null;
    await account.save();

    await Session.deleteMany({ account: account._id });
    return account;
}

/** Brings a removed client back, with their password, their site key and everything they sent. */
export async function restoreClient(id: string): Promise<AccountDocument> {
    const account = await Account.findOne({ _id: id, role: 'client', removedAt: { $ne: null } });
    if (account === null) throw new HttpError(404, 'There is no removed client with that id.');

    account.removedAt = null;
    await account.save();
    return account;
}

/** how much is saved under one login */
export type Holdings = { requests: number; assessments: number; subscribers: number };

/**
 * What each of these logins holds, by account id. two logins for one business each have
 * their own, so this is how to tell which of them is the real one.
 */
export async function holdingsOf(accounts: Array<{ _id: Types.ObjectId }>): Promise<(account: { _id: Types.ObjectId }) => Holdings> {
    const ids = accounts.map((account) => account._id);
    const [requests, assessments, subscribers] = await Promise.all([
        countByAccount(ChangeRequest, ids),
        countByAccount(AssessmentResult, ids),
        countByAccount(Subscriber, ids)
    ]);
    return ({ _id }) => ({
        requests: requests.get(String(_id)) ?? 0,
        assessments: assessments.get(String(_id)) ?? 0,
        subscribers: subscribers.get(String(_id)) ?? 0
    });
}

// -------------------- helpers --------------------

/** a client that hasn't been removed. never an admin, so none of this can be done to my own login */
async function findClient(id: string): Promise<AccountDocument> {
    const account = await Account.findOne({ _id: id, role: 'client', ...NOT_REMOVED });
    if (account === null) throw new HttpError(404, 'There is no client with that id.');
    return account;
}

async function assertEmailIsFree(email: string): Promise<void> {
    const taken = await Account.findOne({ email }).lean();
    if (taken === null) return;
    throw new HttpError(409, taken.removedAt
        ? 'A client with that email was removed. Restore them from the removed list instead.'
        : 'There is already a login with that email. To send them another link, press New link next to it.');
}

function isDuplicate(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === DUPLICATE_KEY;
}

/** the one thing countByAccount needs a model to be able to do */
type Groupable = { aggregate<Row>(pipeline: PipelineStage[]): Aggregate<Row[]> };

async function countByAccount(Model: Groupable, ids: Types.ObjectId[]): Promise<Map<string, number>> {
    const rows = await Model.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { account: { $in: ids } } },
        { $group: { _id: '$account', count: { $sum: 1 } } }
    ]);
    return new Map(rows.map((row) => [String(row._id), row.count]));
}
