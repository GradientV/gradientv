// making a client's login from the terminal
//
//   npm run add-client -- "Client Name" owner@example.com client-project
//
// the last one is their site's project name on Vercel, for the stats page. it's optional.
// add --admin to make a login for me instead of for a client.
//
// it prints a link. send that to the client: it lets them pick their own password,
// it works once, and it stops working after 7 days. i never see or pick their password.
// running this again with the same email makes a fresh link, which is also how a
// forgotten password gets fixed.
// for a client, the admin page on the portal does all of this with buttons.
// this is for an admin login, starting with the first one
//
// by itself this makes the login in the database on my laptop, for testing.
// add --live to make it in the real one (Atlas), the one gradientv.com uses:
//
//   npm run add-client -- "Client Name" owner@example.com client-project --live
//
// (settings.ts is where --live is explained)
import mongoose from 'mongoose';
import { connectDatabase } from '../src/db.js';
import { messageOf } from '../src/middleware/errorHandlers.js';
import { INVITE_DAYS, inviteAccount } from '../src/services/accounts.js';
import { loadSettings, sayWhichDatabase } from './settings.js';

const args = process.argv.slice(2);
const isAdmin = args.includes('--admin');
const isLive = loadSettings(args);
const [businessName, email, vercelProject] = args.filter((arg) => !arg.startsWith('--'));

if (!businessName || !email || !/^\S+@\S+\.\S+$/.test(email)) {
    console.error('Usage: npm run add-client -- "Business name" email@example.com [vercel-project] [--admin] [--live]');
    process.exit(1);
}

// where the portal lives, for the link. my laptop unless .env says otherwise
const SITE_URL = (process.env.SITE_URL ?? 'http://localhost:5173').replace(/\/$/, '');

try {
    await connectDatabase();
    sayWhichDatabase(isLive);

    const { account, token, isNew, wasRemoved } = await inviteAccount({
        businessName,
        email,
        vercelProject,
        role: isAdmin ? 'admin' : undefined
    });

    if (wasRemoved) console.log(`${account.email} had been removed. It's back, with everything it had.`);
    console.log(isNew ? `Made a login for ${account.businessName} (${account.email}).` : `${account.email} already had a login. Here is a fresh link for it.`);
    console.log(`\nSend them this. It works once, for ${INVITE_DAYS} days:\n`);
    // the token goes after a # so it never reaches a server log. the page reads it from there
    console.log(`  ${SITE_URL}/set-password#${token}\n`);
} catch (error) {
    console.error(`That didn't work: ${messageOf(error)}`);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
