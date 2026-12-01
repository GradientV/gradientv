// the page behind the login: who is signed in, a way out, and the two things
// the portal is for, the request box and the site's stats. a client whose own
// website sends things here gets two more cards under those
//
// the admin login (me) gets something else: the plan requests from the public site,
// every client's requests in one list, the clients themselves (adding and removing
// them), and a menu to look at any client's portal the way that client sees it
//
// the real protection is on the server (requireAuth). this page just doesn't
// bother drawing itself for someone who isn't signed in, it sends them to the form
import { lazy, Suspense, useState } from 'react';
import { Navigate } from 'react-router';
import type { AccountJSON, ClientJSON } from '../../../shared/portal';
import Seo from '../components/Seo';
import AssessmentResults from '../components/portal/AssessmentResults';
import ClientPicker from '../components/portal/ClientPicker';
import NewsletterSignups from '../components/portal/NewsletterSignups';
import PlanInbox from '../components/portal/PlanInbox';
import RequestBox from '../components/portal/RequestBox';
import RequestInbox from '../components/portal/RequestInbox';
import { BUTTON_STYLES } from '../components/ui/ButtonLink';
import Eyebrow from '../components/ui/Eyebrow';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import { useClients } from '../hooks/useClients';

const CARD_CLASS = 'border border-line bg-paper-bright p-6 sm:p-8';

// the stats card brings the chart library (Recharts) with it, and that's a big file.
// lazy() makes Vite put it in a separate file that the browser only downloads when
// this card is about to show, after signing in. so someone reading the public site
// never downloads a chart library they won't see
const SiteStats = lazy(() => import('../components/portal/SiteStats'));
// only the admin login ever draws this one, so nobody else downloads it
const ClientManager = lazy(() => import('../components/portal/ClientManager'));

// the cards a client sees. this gets used two ways:
//   for the client who is signed in: account is theirs, and there's no viewAs
//   for me, looking at a client: account is that client, and viewAs is their id.
//   the cards pass it along, and the server answers as it would for them (read only)
function ClientCards({ account, viewAs }: { account: AccountJSON; viewAs?: string }) {
    const { t } = useLocale();
    const words = t.portal;

    return (
        <div className="grid items-start gap-5 md:grid-cols-2">
            <RequestBox viewAs={viewAs} />
            {/* what shows for the moment it takes the stats file to download */}
            <Suspense
                fallback={(
                    <section className={CARD_CLASS}>
                        <h2 className="display-md">{words.stats.heading}</h2>
                        <p role="status" className="mt-6 text-ink-soft">{words.stats.loading}</p>
                    </section>
                )}
            >
                <SiteStats viewAs={viewAs} />
            </Suspense>
            {/* two more cards for a client whose own website sends things here:
                the assessments finished on it, and its newsletter signups */}
            {account.siteSendsData && (
                <>
                    <AssessmentResults viewAs={viewAs} />
                    <NewsletterSignups viewAs={viewAs} />
                </>
            )}
        </div>
    );
}

// what i see: my inbox and my clients, or one client's portal as they see it
function AdminPortal() {
    const { t } = useLocale();
    const words = t.portal;

    const { clients, error, put } = useClients();
    // the client whose portal i'm looking at, or null for my own inbox
    const [viewing, setViewing] = useState<ClientJSON | null>(null);
    // goes up when a client is removed or restored, because their requests leave the inbox or come back to it
    const [inboxVersion, setInboxVersion] = useState(0);

    function handleChange(client: ClientJSON) {
        const before = clients?.find((one) => one.id === client.id);
        if (before && before.isRemoved !== client.isRemoved) setInboxVersion((version) => version + 1);
        put(client);
    }

    return (
        <>
            <div className="mt-8">
                <ClientPicker clients={clients} error={error} client={viewing} onPick={setViewing} />
            </div>
            {viewing === null ? (
                // new leads first, then what existing clients asked for, then the clients themselves
                <div className="mt-5 space-y-5">
                    <PlanInbox />
                    <RequestInbox key={inboxVersion} />
                    <Suspense fallback={null}>
                        <ClientManager clients={clients} loadError={error} onChange={handleChange} />
                    </Suspense>
                </div>
            ) : (
                <>
                    <p role="status" className="mt-5 border border-line bg-paper-bright px-4 py-3 text-sm">
                        {words.viewAs.noticeStart} <strong className="font-medium">{viewing.businessName}</strong> {words.viewAs.noticeEnd}
                    </p>
                    {/* key: picking a different client throws these cards away and builds fresh
                        ones, so nothing from the last client lingers while the new one loads */}
                    <div className="mt-5">
                        <ClientCards key={viewing.id} account={viewing} viewAs={viewing.id} />
                    </div>
                </>
            )}
        </>
    );
}

export default function PortalView() {
    const { t, to } = useLocale();
    const { account, status, signOut } = useAuth();
    const [isLeaving, setIsLeaving] = useState(false);
    const words = t.portal;

    if (status === 'signedOut') return <Navigate to={to('login')} replace />;

    async function handleSignOut() {
        setIsLeaving(true);
        try {
            await signOut();
        } catch {
            // the server couldn't be reached, so they are still signed in. let them try again
            setIsLeaving(false);
        }
    }

    return (
        <>
            <Seo pageId="portal" title={words.seo.title} description={words.seo.description} />

            <section className="relative">
                <div className="tx tx-waves" aria-hidden="true" />

                <div className="wrap relative py-12 md:py-20">
                    <Eyebrow>{words.label}</Eyebrow>

                    {status === 'checking' ? (
                        <p role="status" className="mt-6 text-ink-soft">{words.checking}</p>
                    ) : (
                        <>
                            <div className="mt-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
                                <div>
                                    <h1 className="display-lg">{account.businessName}</h1>
                                    <p className="mt-2 text-ink-soft">{words.signedInAs} {account.email}</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleSignOut}
                                    disabled={isLeaving}
                                    className={`${BUTTON_STYLES.base} ${BUTTON_STYLES.outline} cursor-pointer disabled:cursor-default disabled:opacity-60`}
                                >
                                    {isLeaving ? words.signingOut : words.signOut}
                                </button>
                            </div>

                            {account.role === 'admin' ? (
                                <AdminPortal />
                            ) : (
                                /* ---------- a client: their own cards ---------- */
                                <div className="mt-10">
                                    <ClientCards account={account} />
                                </div>
                            )}
                        </>
                    )}
                </div>
            </section>
        </>
    );
}
