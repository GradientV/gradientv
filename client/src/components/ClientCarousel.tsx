// the Clients section: the logos in one row, three at a time on a wide screen (two on a
// tablet, one and a peek on a phone). it moves along by one tile every few seconds and
// goes around forever. it can also be swiped, scrolled, or moved with the arrows.
// the whole tile is the link to their site.
// to add a client: put the logo in public/images/clients and add it to CLIENTS in src/data/site.ts
//
// how "forever" works: once the section is about to come into view, the row is drawn three
// times over and starts on the middle set. whenever it comes to rest in the first or last
// set, it jumps to the same tile in the middle one, which looks identical.
// the built HTML has the clients once, and without JavaScript it's a plain row to scroll
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocale } from '../context/LocaleContext';
import { CLIENTS } from '../data/site';
import SectionHeader from './SectionHeader';
import { ArrowOutIcon, ArrowRightIcon } from './ui/Icons';

const SECONDS_PER_TILE = 4;

const ARROW_CLASS = 'inline-flex h-10 w-10 cursor-pointer items-center justify-center border border-ink/30 transition-colors hover:bg-ink hover:text-paper';

const prefersLessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function ClientCarousel() {
    const { t } = useLocale();
    const words = t.home.carousel;

    const row = useRef<HTMLUListElement>(null);
    const isTouching = useRef(false);
    const heading = useRef<number | null>(null); // the tile a move is on its way to, so quick presses add up
    const [isLooped, setIsLooped] = useState(false); // the two extra sets are drawn
    const [isOnScreen, setIsOnScreen] = useState(false);
    const [isPaused, setIsPaused] = useState(false); // the Pause button
    const [isHeld, setIsHeld] = useState(false); // the mouse, a finger or keyboard focus is on a tile
    const [presses, setPresses] = useState(0); // counts arrow presses, so each one restarts the wait

    /** how far apart two tiles are, in pixels */
    const tileStep = useCallback(() => {
        const [first, second] = row.current?.children ?? [];
        return first instanceof HTMLElement && second instanceof HTMLElement ? second.offsetLeft - first.offsetLeft : 0;
    }, []);

    /** back to the middle set, on the same tile. nothing appears to move */
    const recenter = useCallback(() => {
        const list = row.current;
        const step = tileStep();
        if (!list || !step) return;
        const index = Math.round(list.scrollLeft / step);
        const middle = CLIENTS.length + (index % CLIENTS.length);
        if (index !== middle) list.scrollTo({ left: middle * step, behavior: 'instant' });
    }, [tileStep]);

    const move = useCallback((direction: 1 | -1) => {
        const list = row.current;
        const step = tileStep();
        if (!list || !step) return;
        if (heading.current === null && list.children.length > CLIENTS.length) recenter();
        const from = heading.current ?? Math.round(list.scrollLeft / step);
        // as far as the row goes. it recenters once it settles, so this only stops a burst of presses
        const last = Math.round((list.scrollWidth - list.clientWidth) / step);
        const target = Math.min(last, Math.max(0, from + direction));
        // nowhere left to go means nothing will scroll, so nothing would clear it
        heading.current = Math.abs(target * step - list.scrollLeft) > 1 ? target : null;
        list.scrollTo({ left: target * step, behavior: prefersLessMotion() ? 'instant' : 'smooth' });
    }, [recenter, tileStep]);

    // someone who asked their device for less motion starts with it paused
    useEffect(() => {
        if (prefersLessMotion()) setIsPaused(true);
    }, []);

    // get the extra sets ready shortly before the section scrolls into view,
    // and only move while it's in view
    useEffect(() => {
        const list = row.current;
        if (!list) return undefined;
        const nearby = new IntersectionObserver(([entry]) => {
            if (entry?.isIntersecting) setIsLooped(true);
        }, { rootMargin: '600px 0px' });
        const visible = new IntersectionObserver(([entry]) => setIsOnScreen(Boolean(entry?.isIntersecting)), { threshold: 0.3 });
        nearby.observe(list);
        visible.observe(list);
        return () => {
            nearby.disconnect();
            visible.disconnect();
        };
    }, []);

    // start on the middle set
    useLayoutEffect(() => {
        if (isLooped) row.current?.scrollTo({ left: CLIENTS.length * tileStep(), behavior: 'instant' });
    }, [isLooped, tileStep]);

    // once a swipe, a scroll or a move has settled, go back to the middle set.
    // browsers without the scrollend event get a pause in the scrolling instead
    useEffect(() => {
        const list = row.current;
        if (!list || !isLooped) return undefined;
        let timer = 0;
        const onSettled = () => {
            heading.current = null;
            if (!isTouching.current) recenter();
        };
        const onScroll = () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(onSettled, 250);
        };
        const hasScrollEnd = 'onscrollend' in window;
        if (hasScrollEnd) list.addEventListener('scrollend', onSettled);
        else list.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            window.clearTimeout(timer);
            list.removeEventListener('scrollend', onSettled);
            list.removeEventListener('scroll', onScroll);
        };
    }, [isLooped, recenter]);

    const isMoving = isLooped && isOnScreen && !isPaused && !isHeld;
    useEffect(() => {
        if (!isMoving) return undefined;
        const timer = window.setInterval(() => {
            if (!document.hidden) move(1);
        }, SECONDS_PER_TILE * 1000);
        return () => window.clearInterval(timer);
    }, [isMoving, move, presses]);

    function handleArrow(direction: 1 | -1) {
        move(direction);
        setPresses((count) => count + 1);
    }

    function handleTouch(isDown: boolean) {
        isTouching.current = isDown;
        heading.current = null;
        setIsHeld(isDown);
    }

    // set 1 is the real one. 0 and 2 are the copies on either side of it
    const tiles = (isLooped ? [0, 1, 2] : [1]).flatMap((set) => CLIENTS.map((client) => ({ client, set })));

    return (
        <>
            <SectionHeader
                title={t.home.clientsLabel}
                action={(
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setIsPaused((paused) => !paused)}
                            className="mr-3 cursor-pointer py-2 text-sm font-medium underline decoration-ink/30 underline-offset-4 transition-colors hover:decoration-ink"
                        >
                            {isPaused ? words.play : words.pause}
                        </button>
                        <button type="button" aria-label={words.previous} onClick={() => handleArrow(-1)} className={ARROW_CLASS}>
                            <ArrowRightIcon className="h-4 w-4 rotate-180" />
                        </button>
                        <button type="button" aria-label={words.next} onClick={() => handleArrow(1)} className={ARROW_CLASS}>
                            <ArrowRightIcon className="h-4 w-4" />
                        </button>
                    </div>
                )}
            />

            <ul
                ref={row}
                onPointerEnter={(event) => { if (event.pointerType === 'mouse') setIsHeld(true); }}
                onPointerLeave={(event) => { if (event.pointerType === 'mouse') setIsHeld(false); }}
                onTouchStart={() => handleTouch(true)}
                onTouchEnd={() => handleTouch(false)}
                onTouchCancel={() => handleTouch(false)}
                onFocus={(event) => { if (event.target.matches(':focus-visible')) setIsHeld(true); }}
                onBlur={() => setIsHeld(false)}
                className="relative mt-10 flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                {tiles.map(({ client, set }) => {
                    const isCopy = set !== 1;
                    return (
                        // a copy can be seen and clicked, but the keyboard and screen readers get each client once
                        <li
                            key={`${set}-${client.name}`}
                            aria-hidden={isCopy || undefined}
                            className="shrink-0 basis-[85%] snap-start sm:basis-[calc((100%-1rem)/2)] lg:basis-[calc((100%-2rem)/3)]"
                        >
                            <a
                                href={client.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                tabIndex={isCopy ? -1 : undefined}
                                // the row cuts off anything outside it, so the focus ring goes inside the tile
                                className="group flex h-full flex-col border border-line bg-paper-bright/70 p-5 transition-colors hover:border-ink/40 focus-visible:outline-offset-[-3px]!"
                            >
                                <div className="flex h-44 items-center justify-center sm:h-52">
                                    <img
                                        src={client.logo}
                                        alt=""
                                        width={client.width}
                                        height={client.height}
                                        // a tile off to the side has to be loaded before it slides in
                                        loading={isLooped ? 'eager' : 'lazy'}
                                        className="max-h-full w-auto max-w-[78%] object-contain"
                                    />
                                </div>
                                <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4">
                                    <span className="font-display font-medium">{client.name}</span>
                                    <span className="flex shrink-0 items-center gap-1.5 text-sm text-ink-soft">
                                        {t.home.visit}
                                        <ArrowOutIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                                    </span>
                                </div>
                            </a>
                        </li>
                    );
                })}
            </ul>
        </>
    );
}
