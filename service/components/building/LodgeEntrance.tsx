"use client"

import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react"

import { FOCUS_RING_INSET } from "@/components/ds/focus-styles"
import { LodgeExterior } from "@/components/ds/LodgeExterior"
import {
    ENTRANCE_FADE_TRANSITION,
    LODGE_ENTER_MS,
    LODGE_FADE_START_MS,
    PREFERS_REDUCED_MOTION_QUERY,
} from "@/components/ds/motion-styles"
import { PAGE_TITLE } from "@/components/ds/page-styles"
import { MUTED_PROSE } from "@/components/ds/text-styles"
import { LODGE_HEADING_ID, LODGE_PRESSED_ATTRIBUTE, LODGE_READY_ATTRIBUTE } from "@/lib/building/lodge"
import { LODGE_NAME } from "@/lib/seo"
import { WALK_LAYER_SELECTOR } from "@/lib/walk/view"

import {
    focusNextShown,
    isLodgeEntering,
    isLodgeOutside,
    isWalkOn,
    markLodgeEntered,
    setLodgeEntering,
    setLodgeOutside,
    subscribeLodgeView,
    takeFocusOnShow,
} from "./lodge-view"

const LINE = "建物を押すと、中に入ります"

// In the HTML from the start, hidden by CSS, and shown by the lodge-outside variant only while
// <html data-lodge="outside"> is set (before the first paint), so that the info center reads without JavaScript.
const LAYER =
    `hidden lodge-outside:flex fixed inset-0 z-ds-lodge flex-col items-center justify-center gap-ds-3 overflow-hidden ` +
    `cursor-pointer border-0 bg-ds-bg p-ds-3 font-ds text-ds-base text-ds-fg ${FOCUS_RING_INSET}`
const FADING: CSSProperties = { opacity: 0, transition: ENTRANCE_FADE_TRANSITION }

type PageLock = {
    /** Gives the page its scrolling back (more than once is fine). */
    releaseScroll: () => void
    /** Undoes everything that was done. */
    release: () => void
}

/** Makes everything around the layer inert and stops the page from scrolling. */
function lockPage(layer: HTMLElement): PageLock {
    const locked: Element[] = []
    for (let node: Element = layer; node !== document.body && node.parentElement; node = node.parentElement) {
        for (const sibling of Array.from(node.parentElement.children)) {
            if (sibling === node || sibling.hasAttribute("inert")) continue
            sibling.setAttribute("inert", "")
            locked.push(sibling)
        }
    }
    const root = document.documentElement
    const overflow = root.style.overflow
    root.style.overflow = "hidden"
    let scrollLocked = true
    const releaseScroll = () => {
        if (!scrollLocked) return
        scrollLocked = false
        root.style.overflow = overflow
    }
    return {
        releaseScroll,
        release: () => {
            for (const element of locked) element.removeAttribute("inert")
            releaseScroll()
        },
    }
}

/**
 * The first screen of Home: the title, the lodge seen from outside and one line, all in one button.
 * Pressing it zooms to the door, opens it and fades; then the attribute goes, the visit is marked, and the
 * focus moves to the walk or to the heading of the info center. With prefers-reduced-motion it switches at once.
 *
 * The inert page and the stopped scrolling are decided here alone, for the first screen and the walk: two owners
 * would undo each other's lock.
 */
export function LodgeEntrance() {
    const outside = useSyncExternalStore(subscribeLodgeView, isLodgeOutside, () => false)
    const entering = useSyncExternalStore(subscribeLodgeView, isLodgeEntering, () => false)
    const walk = useSyncExternalStore(subscribeLodgeView, isWalkOn, () => false)
    const layer = useRef<HTMLButtonElement>(null)
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const fadeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const lock = useRef<PageLock | undefined>(undefined)
    const fading = useRef(false)
    const arrived = useRef(false)

    useEffect(() => {
        const node = layer.current
        const root = document.documentElement
        // Once: in React's development double run, the second would take the mark of the first for a move.
        if (!arrived.current) {
            arrived.current = true
            // A move inside the site (React was running) or an early press goes on with the keys on the walk.
            const moved = root.hasAttribute(LODGE_READY_ATTRIBUTE) || root.hasAttribute(LODGE_PRESSED_ATTRIBUTE)
            if (moved && isWalkOn() && !isLodgeOutside()) focusNextShown()
            root.removeAttribute(LODGE_PRESSED_ATTRIBUTE)
        }
        // From here a press is React's: the boot script's fallback (enter without motion) stands down.
        root.setAttribute(LODGE_READY_ATTRIBUTE, "")
        return () => {
            clearTimeout(timer.current)
            clearTimeout(fadeTimer.current)
            setLodgeEntering(false)
            // Left Home while outside (「外から見る」 then a back button): coming back inside the site starts inside.
            // Checked after the commit, so that React's development double run of effects keeps the layer.
            setTimeout(() => {
                if (node?.isConnected || !isLodgeOutside()) return
                markLodgeEntered()
                setLodgeOutside(false)
            })
        }
    }, [])

    useEffect(() => {
        const walkLayer = walk ? document.querySelector<HTMLElement>(WALK_LAYER_SELECTOR) : null
        const top = outside ? layer.current : walkLayer
        const current = top ? lockPage(top) : undefined
        lock.current = current
        // The walk failed while the first screen fades over it: the guidebook is about to show.
        if (fading.current && !walk) current?.releaseScroll()
        // The cleanup of the locked state has run before this: what takes the focus is no longer inert.
        // While hydrating, the values are still the server's: the mark waits for those of <html>.
        if (outside === isLodgeOutside() && walk === isWalkOn() && takeFocusOnShow()) {
            if (outside) layer.current?.focus()
            else if (walkLayer) walkLayer.querySelector<HTMLElement>('[role="application"]')?.focus({ preventScroll: true })
            else document.getElementById(LODGE_HEADING_ID)?.focus()
        }
        return () => {
            current?.release()
            lock.current = undefined
        }
    }, [outside, walk])

    const finish = () => {
        timer.current = undefined
        fadeTimer.current = undefined
        fading.current = false
        markLodgeEntered()
        focusNextShown()
        // Outside goes first, so that the walk stays in place between the two.
        setLodgeOutside(false)
        setLodgeEntering(false)
    }

    const enter = () => {
        if (!outside || timer.current !== undefined) return
        if (window.matchMedia(PREFERS_REDUCED_MOTION_QUERY).matches) {
            finish()
            return
        }
        setLodgeEntering(true)
        // The scrollbar comes back while the layer is still opaque, so the info center does not shift in view.
        // The walk keeps the page still.
        fadeTimer.current = setTimeout(() => {
            fading.current = true
            if (!isWalkOn()) lock.current?.releaseScroll()
        }, LODGE_FADE_START_MS)
        timer.current = setTimeout(finish, LODGE_ENTER_MS)
    }

    return (
        <button
            ref={layer}
            type="button"
            data-part="lodge-entrance"
            className={LAYER}
            style={entering ? FADING : undefined}
            // The first screen comes up under the press on 「外に出る」 or 「外から見る」: the second click of a double
            // click and a held Enter are not a wish to go back in.
            onClick={(event) => {
                if (event.detail < 2) enter()
            }}
            onKeyDown={(event) => {
                if (event.repeat) event.preventDefault()
            }}
        >
            <span className={PAGE_TITLE}>{LODGE_NAME}</span>
            <LodgeExterior entering={entering} />
            <span className={MUTED_PROSE}>{LINE}</span>
        </button>
    )
}
