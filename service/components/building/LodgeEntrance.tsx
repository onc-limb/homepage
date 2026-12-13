"use client"

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react"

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
import { LODGE_HEADING_ID, LODGE_READY_ATTRIBUTE } from "@/lib/building/lodge"
import { LODGE_NAME } from "@/lib/seo"

import { isLodgeOutside, markLodgeEntered, setLodgeOutside, subscribeLodgeView, takeFocusOnShow } from "./lodge-view"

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
 * focus moves to the heading of the info center. With prefers-reduced-motion it switches at once.
 */
export function LodgeEntrance() {
    const outside = useSyncExternalStore(subscribeLodgeView, isLodgeOutside, () => false)
    const [entering, setEntering] = useState(false)
    const layer = useRef<HTMLButtonElement>(null)
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const fadeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const lock = useRef<PageLock | undefined>(undefined)
    const justEntered = useRef(false)

    useEffect(() => {
        const node = layer.current
        // From here a press is React's: the boot script's fallback (enter without motion) stands down.
        document.documentElement.setAttribute(LODGE_READY_ATTRIBUTE, "")
        return () => {
            clearTimeout(timer.current)
            clearTimeout(fadeTimer.current)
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
        if (outside) {
            if (!layer.current) return undefined
            const current = lockPage(layer.current)
            lock.current = current
            if (takeFocusOnShow()) layer.current.focus()
            return () => {
                current.release()
                lock.current = undefined
            }
        }
        // The cleanup of the locked state has run before this: the heading is no longer inert.
        if (justEntered.current) {
            justEntered.current = false
            document.getElementById(LODGE_HEADING_ID)?.focus()
        }
    }, [outside])

    const finish = () => {
        timer.current = undefined
        fadeTimer.current = undefined
        markLodgeEntered()
        justEntered.current = true
        setEntering(false)
        setLodgeOutside(false)
    }

    const enter = () => {
        if (!outside || timer.current !== undefined) return
        if (window.matchMedia(PREFERS_REDUCED_MOTION_QUERY).matches) {
            finish()
            return
        }
        setEntering(true)
        // The scrollbar comes back while the layer is still opaque, so the info center does not shift in view.
        fadeTimer.current = setTimeout(() => lock.current?.releaseScroll(), LODGE_FADE_START_MS)
        timer.current = setTimeout(finish, LODGE_ENTER_MS)
    }

    return (
        <button
            ref={layer}
            type="button"
            data-part="lodge-entrance"
            className={LAYER}
            style={entering ? FADING : undefined}
            onClick={enter}
        >
            <span className={PAGE_TITLE}>{LODGE_NAME}</span>
            <LodgeExterior entering={entering} />
            <span className={MUTED_PROSE}>{LINE}</span>
        </button>
    )
}
