// what the admin page can do to a client's login: add one, edit one, make a fresh link, remove
// one, and restore a removed one. only the admin can, only to clients, and removing shuts every
// way in without erasing anything
import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import request, { type Agent } from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientJSON } from '../../shared/portal.js';
import { Account, type AccountDocument } from '../src/models/Account.js';
import { AssessmentResult } from '../src/models/AssessmentResult.js';
import { ChangeRequest } from '../src/models/ChangeRequest.js';
import { Session } from '../src/models/Session.js';
import { Subscriber } from '../src/models/Subscriber.js';
import { giveSiteKey, inviteAccount } from '../src/services/accounts.js';
import { app, idOf, makeAdmin, makeClient, PASSWORD, signIn, siteKeyFor } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;
const NEW_PASSWORD = 'a brand new password';
const NO_CLIENT = { error: 'There is no client with that id.' };
const NO_MATCH = { error: 'That email and password do not match.' };
const LINK_GONE = { error: 'This link does not work anymore. Ask us for a new one.' };
const CAFE = { businessName: 'Example Cafe', email: 'cafe@example.com', vercelProject: 'example-cafe' };

let admin: AccountDocument;
let bakery: AccountDocument;
let adminBrowser: Agent;

beforeEach(async () => {
    admin = await makeAdmin('admin@example.com');
    bakery = await makeClient('Example Bakery', 'bakery@example.com');
    adminBrowser = await signIn(admin);
});

function add(body: unknown) {
    return adminBrowser.post('/api/admin/clients').send(body as object);
}

function login(email: string, password = PASSWORD) {
    return request(app).post('/api/auth/login').send({ email, password });
}

async function listed(): Promise<ClientJSON[]> {
    const res = await adminBrowser.get('/api/admin/clients').expect(200);
    return res.body as ClientJSON[];
}

describe('who can use these', () => {
    const doors = (id: string): Array<[string, (browser: Agent | ReturnType<typeof request>) => request.Test]> => [
        ['add', (browser) => browser.post('/api/admin/clients').send(CAFE)],
        ['edit', (browser) => browser.patch(`/api/admin/clients/${id}`).send({ businessName: 'Changed', vercelProject: 'changed' })],
        ['new link', (browser) => browser.post(`/api/admin/clients/${id}/invite`)],
        ['remove', (browser) => browser.delete(`/api/admin/clients/${id}`)],
        ['restore', (browser) => browser.post(`/api/admin/clients/${id}/restore`)]
    ];

    it('nobody signed out: a 401 from each, and nothing changes', async () => {
        for (const [, knock] of doors(idOf(bakery))) {
            await knock(request(app)).expect(401, { error: 'Sign in to see this.' });
        }
        expect(await Account.countDocuments({ role: 'client' })).toBe(1);
        expect((await Account.findById(bakery._id).lean())?.removedAt).toBeNull();
    });

    it('not a client, not even on their own login: a 403 from each, and nothing changes', async () => {
        const browser = await signIn(bakery);
        for (const [, knock] of doors(idOf(bakery))) {
            await knock(browser).expect(403, { error: 'Only GradientV can do that.' });
        }
        const saved = await Account.findById(bakery._id).lean();
        expect(saved).toMatchObject({ removedAt: null, inviteHash: null, businessName: 'Example Bakery', vercelProject: null });
        expect(await Account.countDocuments({ role: 'client' })).toBe(1);
    });

    it('and never on an admin login, which answers like an id that does not exist', async () => {
        const partner = await makeAdmin('partner@example.com');
        for (const id of [idOf(admin), idOf(partner), String(new Types.ObjectId())]) {
            await adminBrowser.patch(`/api/admin/clients/${id}`).send({ businessName: 'Changed' }).expect(404, NO_CLIENT);
            await adminBrowser.post(`/api/admin/clients/${id}/invite`).expect(404, NO_CLIENT);
            await adminBrowser.delete(`/api/admin/clients/${id}`).expect(404, NO_CLIENT);
            await adminBrowser.post(`/api/admin/clients/${id}/restore`).expect(404);
        }
        // still signed in, so it really wasn't removed
        await adminBrowser.get('/api/auth/me').expect(200);
        expect((await Account.findById(partner._id).lean())?.inviteHash).toBeNull();
    });

    it('answers an id that is not shaped like one with a 404', async () => {
        await adminBrowser.patch('/api/admin/clients/nope').send({ businessName: 'Changed' }).expect(404);
        await adminBrowser.post('/api/admin/clients/nope/invite').expect(404);
        await adminBrowser.delete('/api/admin/clients/nope').expect(404);
        await adminBrowser.post('/api/admin/clients/nope/restore').expect(404);
    });
});

describe('adding a client', () => {
    it('makes a login and a link that lets them pick their own password', async () => {
        const res = await add({ ...CAFE, email: '  Cafe@Example.COM ' }).expect(201);
        expect(res.body).toEqual({
            client: {
                id: expect.any(String),
                businessName: 'Example Cafe',
                email: 'cafe@example.com',
                role: 'client',
                siteSendsData: false,
                hasSignedUp: false,
                vercelProject: 'example-cafe',
                inviteExpiresAt: expect.any(String),
                isRemoved: false,
                holds: { requests: 0, assessments: 0, subscribers: 0 }
            },
            token: expect.any(String)
        });
        const days = (new Date(res.body.client.inviteExpiresAt).getTime() - Date.now()) / DAY;
        expect(days).toBeGreaterThan(6.9);
        expect(days).toBeLessThanOrEqual(7);

        const browser = request.agent(app);
        await browser.post('/api/auth/set-password').send({ token: res.body.token, password: NEW_PASSWORD }).expect(200);
        await browser.get('/api/auth/me').expect(200);
        await login('cafe@example.com', NEW_PASSWORD).expect(200);
        expect((await listed()).find((one) => one.email === 'cafe@example.com')).toMatchObject({ hasSignedUp: true, inviteExpiresAt: null });
    });

    it('keeps only a hash of the link', async () => {
        const { body } = await add(CAFE).expect(201);
        const saved = await Account.findOne({ email: 'cafe@example.com' }).lean();
        expect(saved?.inviteHash).toBe(createHash('sha256').update(body.token as string).digest('hex'));
        expect(JSON.stringify(saved)).not.toContain(body.token);
        // and the list never has it either
        expect(JSON.stringify(await listed())).not.toContain(body.token);
    });

    it('only ever makes a client, whatever else the body says', async () => {
        await add({ ...CAFE, role: 'admin', passwordHash: 'x', siteKeyHash: 'x', removedAt: null, failedLogins: 9 }).expect(201);
        expect(await Account.findOne({ email: 'cafe@example.com' }).lean()).toMatchObject({
            role: 'client', passwordHash: null, siteKeyHash: null, failedLogins: 0
        });
    });

    it('does not need a Vercel project', async () => {
        for (const [n, vercelProject] of ['', '   ', null, undefined].entries()) {
            const res = await add({ businessName: 'Example Cafe', email: `cafe${n}@example.com`, vercelProject }).expect(201);
            expect(res.body.client.vercelProject).toBeNull();
        }
    });

    it.each([
        ['no business name', { ...CAFE, businessName: '  ' }, 'The business name is missing.'],
        ['a business name that is not text', { ...CAFE, businessName: { $ne: null } }, 'The business name has to be text.'],
        ['a business name that is too long', { ...CAFE, businessName: 'x'.repeat(121) }, 'The business name has to be 120 characters at most.'],
        ['no email', { businessName: 'Example Cafe' }, 'The email is missing.'],
        ['an operator object as the email (NoSQL injection)', { ...CAFE, email: { $gt: '' } }, 'The email has to be text.'],
        ['an email that is not one', { ...CAFE, email: 'cafe at example' }, 'That is not an email address.'],
        ['an email with a line break in it', { ...CAFE, email: 'cafe@example.com\nbcc@example.com' }, 'That is not an email address.'],
        ['a project with spaces', { ...CAFE, vercelProject: 'example cafe' }, 'The Vercel project is its name on Vercel: letters, numbers and dashes, no spaces.'],
        ['a project that could reach another address', { ...CAFE, vercelProject: '../teams?x=1' }, 'The Vercel project is its name on Vercel: letters, numbers and dashes, no spaces.'],
        ['nothing at all', undefined, 'The business name is missing.']
    ])('turns down %s with a 400 and saves nothing', async (_case, body, error) => {
        await add(body).expect(400, { error });
        expect(await Account.countDocuments({ role: 'client' })).toBe(1);
    });

    it("leaves a login that's already there alone: no new name, no new link", async () => {
        const before = await Account.findById(bakery._id).lean();
        const res = await add({ businessName: 'Somebody Else', email: 'BAKERY@example.com', vercelProject: 'other' }).expect(409);
        expect(res.body.error).toMatch(/already a login with that email/);
        expect(res.body.token).toBeUndefined();
        expect(await Account.findById(bakery._id).lean()).toEqual(before);
    });

    it("can't take over an admin login by adding its email", async () => {
        const before = await Account.findById(admin._id).lean();
        await add({ ...CAFE, email: 'admin@example.com' }).expect(409);
        expect(await Account.findById(admin._id).lean()).toEqual(before);
    });

    it('makes one login when the same one is added twice at the same instant', async () => {
        const answers = await Promise.all([add(CAFE), add(CAFE), add(CAFE)]);
        expect(answers.map((res) => res.status).sort()).toEqual([201, 409, 409]);
        expect(await Account.countDocuments({ email: 'cafe@example.com' })).toBe(1);

        // and the one link that was handed out is the one that works
        const made = answers.find((res) => res.status === 201);
        await request(app).post('/api/auth/invite').send({ token: made?.body.token }).expect(200);
    });
});

describe('editing a client', () => {
    const edit = (body: unknown, account = bakery) => adminBrowser.patch(`/api/admin/clients/${idOf(account)}`).send(body as object);

    it('changes the name and the Vercel project, and what was not sent stays as it was', async () => {
        await edit({ businessName: '  Example Bakery & Cafe ', vercelProject: 'example-bakery' }).expect(200);
        const res = await edit({ businessName: 'Example Bakehouse' }).expect(200);
        expect(res.body).toMatchObject({ id: idOf(bakery), businessName: 'Example Bakehouse', vercelProject: 'example-bakery', email: 'bakery@example.com' });

        await edit({ vercelProject: '' }).expect(200);
        expect(await Account.findById(bakery._id).lean()).toMatchObject({ businessName: 'Example Bakehouse', vercelProject: null });
    });

    it('changes nothing else, whatever the body says, and leaves them signed in', async () => {
        const browser = await signIn(bakery);
        const before = await Account.findById(bakery._id).lean();
        await edit({ email: 'someone@example.com', role: 'admin', passwordHash: 'x', inviteHash: 'x', siteKeyHash: 'x', removedAt: new Date(), _id: idOf(admin) }).expect(200);
        expect({ ...await Account.findById(bakery._id).lean(), updatedAt: null }).toEqual({ ...before, updatedAt: null });
        await browser.get('/api/auth/me').expect(200);
    });

    it.each([
        ['an empty name', { businessName: ' ' }, 'The business name is missing.'],
        ['a name that is not text', { businessName: { $set: 1 } }, 'The business name has to be text.'],
        ['a null name', { businessName: null }, 'The business name is missing.'],
        ['a project that could reach another address', { vercelProject: '../teams?x=1' }, 'The Vercel project is its name on Vercel: letters, numbers and dashes, no spaces.']
    ])('turns down %s with a 400 and changes nothing', async (_case, body, error) => {
        await edit(body).expect(400, { error });
        expect(await Account.findById(bakery._id).lean()).toMatchObject({ businessName: 'Example Bakery', vercelProject: null });
    });

    it("can't be done to someone who was removed", async () => {
        await adminBrowser.delete(`/api/admin/clients/${idOf(bakery)}`).expect(200);
        await edit({ businessName: 'Changed' }).expect(404, NO_CLIENT);
    });
});

describe('a new link', () => {
    const newLink = (account: AccountDocument) => adminBrowser.post(`/api/admin/clients/${idOf(account)}/invite`);

    it('replaces the one before it', async () => {
        const { account, token: first } = await inviteAccount({ businessName: 'Example Cafe', email: 'cafe@example.com' });
        const { body } = await newLink(account).expect(200);

        await request(app).post('/api/auth/invite').send({ token: first }).expect(404, LINK_GONE);
        await request(app).post('/api/auth/invite').send({ token: body.token }).expect(200, { businessName: 'Example Cafe', email: 'cafe@example.com' });
    });

    it('works again for a link that ran out', async () => {
        const { account } = await inviteAccount({ businessName: 'Example Cafe', email: 'cafe@example.com' });
        await Account.updateOne({ _id: account._id }, { inviteExpiresAt: new Date(Date.now() - DAY) });
        // the list says it ran out, so i can tell
        const before = (await listed()).find((one) => one.email === 'cafe@example.com');
        expect(new Date(before?.inviteExpiresAt ?? 0).getTime()).toBeLessThan(Date.now());

        const { body } = await newLink(account).expect(200);
        await request(app).post('/api/auth/set-password').send({ token: body.token, password: NEW_PASSWORD }).expect(200);
    });

    it('leaves a forgotten password, and browsers still signed in with it, working until the link is used', async () => {
        const browser = await signIn(bakery);
        const { body } = await newLink(bakery).expect(200);
        expect(body.client).toMatchObject({ hasSignedUp: true, inviteExpiresAt: expect.any(String) });

        await browser.get('/api/auth/me').expect(200);
        await login('bakery@example.com').expect(200);

        await request(app).post('/api/auth/set-password').send({ token: body.token, password: NEW_PASSWORD }).expect(200);
        await browser.get('/api/auth/me').expect(401);
        await login('bakery@example.com').expect(401);
    });

    it('never writes the token to the request log', async () => {
        const { createApp } = await import('../src/app.js');
        const lines: string[] = [];
        vi.spyOn(console, 'log').mockImplementation((line: unknown) => { lines.push(String(line)); });
        const logged = request.agent(createApp({ logRequests: true }));
        await logged.post('/api/auth/login').send({ email: admin.email, password: PASSWORD }).expect(200);
        const { body } = await logged.post(`/api/admin/clients/${idOf(bakery)}/invite`).expect(200);

        expect(lines.join('\n')).toContain('/invite 200');
        expect(lines.join('\n')).not.toContain(body.token);
    });
});

describe('removing a client', () => {
    const remove = (account: AccountDocument) => adminBrowser.delete(`/api/admin/clients/${idOf(account)}`);
    const restore = (account: AccountDocument) => adminBrowser.post(`/api/admin/clients/${idOf(account)}/restore`);

    it('signs them out everywhere, and only them', async () => {
        const florist = await makeClient('Example Florist', 'florist@example.com');
        const [laptop, phone, floristBrowser] = [await signIn(bakery), await signIn(bakery), await signIn(florist)];

        const res = await remove(bakery).expect(200);
        expect(res.body).toMatchObject({ id: idOf(bakery), isRemoved: true });

        for (const browser of [laptop, phone]) {
            for (const path of ['/api/auth/me', '/api/requests', '/api/stats', '/api/site-data/subscribers']) {
                await browser.get(path).expect(401);
            }
            await browser.post('/api/requests').send({ message: 'Still here?' }).expect(401);
        }
        expect(await Session.countDocuments({ account: bakery._id })).toBe(0);
        await floristBrowser.get('/api/auth/me').expect(200);
        await adminBrowser.get('/api/auth/me').expect(200);
    });

    it('turns down their right password with the same words as an email nobody has', async () => {
        await remove(bakery).expect(200);
        const removed = await login('bakery@example.com').expect(401);
        const nobody = await login('nobody@example.com').expect(401);
        expect(removed.body).toEqual(NO_MATCH);
        expect(removed.body).toEqual(nobody.body);
        expect(removed.headers['set-cookie']).toBeUndefined();

        // and trying over and over never turns into the "too many wrong passwords" a real login would get
        for (let i = 0; i < 6; i++) await login('bakery@example.com', 'a wrong password').expect(401, NO_MATCH);
    });

    it('turns down a session that somehow outlived the removal', async () => {
        const browser = await signIn(bakery);
        // the removal without its sweep of the sessions, as if one had been started in between
        await Account.updateOne({ _id: bakery._id }, { removedAt: new Date() });
        await browser.get('/api/auth/me').expect(401);
        await browser.get('/api/requests').expect(401);
    });

    it('kills a link that was waiting, for good', async () => {
        const { account, token } = await inviteAccount({ businessName: 'Example Cafe', email: 'cafe@example.com' });
        await remove(account).expect(200);
        await request(app).post('/api/auth/invite').send({ token }).expect(404, LINK_GONE);
        await request(app).post('/api/auth/set-password').send({ token, password: NEW_PASSWORD }).expect(404, LINK_GONE);

        // not even after a restore
        await restore(account).expect(200);
        await request(app).post('/api/auth/invite').send({ token }).expect(404, LINK_GONE);
    });

    it("stops their website's key, and it works again once they're restored", async () => {
        const key = await siteKeyFor(bakery);
        const send = () => request(app).post('/api/collect/subscriber').set('Authorization', `Bearer ${key}`).send({ email: 'reader@example.com' });

        await remove(bakery).expect(200);
        await send().expect(401);
        expect(await Subscriber.countDocuments()).toBe(0);
        // a removed login can't be given a new one either
        expect(await giveSiteKey('bakery@example.com', { replace: true })).toMatchObject({ account: null, key: null });

        await restore(bakery).expect(200);
        await send().expect(201);
    });

    it('takes them out of "view as", and their requests out of the inbox', async () => {
        const florist = await makeClient('Example Florist', 'florist@example.com');
        await ChangeRequest.create([
            { account: bakery._id, message: 'New photos for the menu' },
            { account: florist._id, message: 'Add the spring bouquets' }
        ]);
        await remove(bakery).expect(200);

        await adminBrowser.get(`/api/requests?as=${idOf(bakery)}`).expect(404, NO_CLIENT);
        const inbox = await adminBrowser.get('/api/requests').expect(200);
        expect((inbox.body as Array<{ message: string }>).map((one) => one.message)).toEqual(['Add the spring bouquets']);
    });

    it('leaves them on the list, marked removed', async () => {
        await remove(bakery).expect(200);
        expect(await listed()).toMatchObject([{ email: 'bakery@example.com', isRemoved: true }]);
    });

    it('cannot be given a link, or be removed again, while they are removed', async () => {
        await remove(bakery).expect(200);
        await adminBrowser.post(`/api/admin/clients/${idOf(bakery)}/invite`).expect(404, NO_CLIENT);
        await remove(bakery).expect(404, NO_CLIENT);
    });

    it('holds their email, so adding it says to restore them instead of making a second login', async () => {
        await remove(bakery).expect(200);
        const res = await add({ ...CAFE, email: 'bakery@example.com' }).expect(409);
        expect(res.body.error).toBe('A client with that email was removed. Restore them from the removed list instead.');
        expect(await Account.countDocuments({ email: 'bakery@example.com' })).toBe(1);
    });

    it('erases nothing, and restoring brings all of it back', async () => {
        await siteKeyFor(bakery);
        await ChangeRequest.create({ account: bakery._id, message: 'New photos for the menu', status: 'in progress' });
        await AssessmentResult.create({ account: bakery._id, assessmentType: 'quick-check', score: 72, riskLevel: 'medium' });
        await Subscriber.create({ account: bakery._id, email: 'reader@example.com' });
        const before = await Account.findById(bakery._id).lean();

        await remove(bakery).expect(200);
        expect(await ChangeRequest.countDocuments()).toBe(1);
        expect(await AssessmentResult.countDocuments()).toBe(1);
        expect(await Subscriber.countDocuments()).toBe(1);

        const res = await restore(bakery).expect(200);
        expect(res.body).toMatchObject({ isRemoved: false, hasSignedUp: true, siteSendsData: true, holds: { requests: 1, assessments: 1, subscribers: 1 } });
        const after = await Account.findById(bakery._id).lean();
        expect({ ...after, updatedAt: null }).toEqual({ ...before, updatedAt: null });

        // same password, and everything they had
        const browser = await signIn(bakery);
        const requests = await browser.get('/api/requests').expect(200);
        expect(requests.body).toMatchObject([{ message: 'New photos for the menu', status: 'in progress' }]);
        expect((await adminBrowser.get('/api/requests').expect(200)).body).toHaveLength(1);
    });

    it('does not sign anyone back in by restoring', async () => {
        const browser = await signIn(bakery);
        await remove(bakery).expect(200);
        await restore(bakery).expect(200);
        await browser.get('/api/auth/me').expect(401);
    });

    it('restores only someone who was removed', async () => {
        await restore(bakery).expect(404, { error: 'There is no removed client with that id.' });
    });

    it('is undone by npm run add-client too, since its link would not work otherwise', async () => {
        await remove(bakery).expect(200);
        const { token, isNew, wasRemoved } = await inviteAccount({ email: 'bakery@example.com' });
        expect({ isNew, wasRemoved }).toEqual({ isNew: false, wasRemoved: true });
        await request(app).post('/api/auth/set-password').send({ token, password: NEW_PASSWORD }).expect(200);
    });
});

describe('accounts made before removing existed', () => {
    it('work as they always did', async () => {
        // the live database has these: no removedAt field at all, not even null
        await Account.collection.updateOne({ _id: bakery._id }, { $unset: { removedAt: '' } });
        expect(await Account.collection.findOne({ _id: bakery._id })).not.toHaveProperty('removedAt');

        const key = await siteKeyFor(bakery);
        const browser = await signIn(bakery);
        await browser.get('/api/auth/me').expect(200);
        await browser.post('/api/requests').send({ message: 'New photos for the menu' }).expect(201);
        await request(app).post('/api/collect/subscriber').set('Authorization', `Bearer ${key}`).send({ email: 'reader@example.com' }).expect(201);

        expect((await adminBrowser.get('/api/requests').expect(200)).body).toHaveLength(1);
        await adminBrowser.get(`/api/requests?as=${idOf(bakery)}`).expect(200);
        expect(await listed()).toMatchObject([{ email: 'bakery@example.com', isRemoved: false, vercelProject: null }]);
        await adminBrowser.delete(`/api/admin/clients/${idOf(bakery)}`).expect(200);
        await browser.get('/api/auth/me').expect(401);
    });
});

describe('what each login holds', () => {
    it('is counted for that login alone, so two for one business can be told apart', async () => {
        const second = await makeClient('Example Bakery', 'second@example.com');
        await ChangeRequest.create([{ account: bakery._id, message: 'One' }, { account: bakery._id, message: 'Two' }]);
        await AssessmentResult.create({ account: second._id, assessmentType: 'quick-check', score: 72, riskLevel: 'medium' });
        await Subscriber.create([{ account: second._id, email: 'a@example.com' }, { account: second._id, email: 'b@example.com' }, { account: second._id, email: 'c@example.com' }]);

        const clients = await listed();
        expect(clients.find((one) => one.id === idOf(bakery))?.holds).toEqual({ requests: 2, assessments: 0, subscribers: 0 });
        expect(clients.find((one) => one.id === idOf(second))?.holds).toEqual({ requests: 0, assessments: 1, subscribers: 3 });
    });
});
