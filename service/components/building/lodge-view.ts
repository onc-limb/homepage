import { LODGE_ATTRIBUTE, LODGE_ENTERED_KEY, LODGE_ENTERED_VALUE, LODGE_OUTSIDE } from "@/lib/building/lodge"

// <html data-lodge="outside"> is the one source of truth of whether the first screen of Home is shown:
// lodgeBootScript sets it before the first paint, and this module reads, changes and announces it.
const CHANGE_EVENT = "lodgechange"

export function subscribeLodgeView(onChange: () => void): () => void {
    document.addEventListener(CHANGE_EVENT, onChange)
    return () => document.removeEventListener(CHANGE_EVENT, onChange)
}

export function isLodgeOutside(): boolean {
    return document.documentElement.getAttribute(LODGE_ATTRIBUTE) === LODGE_OUTSIDE
}

export function setLodgeOutside(outside: boolean): void {
    if (outside) document.documentElement.setAttribute(LODGE_ATTRIBUTE, LODGE_OUTSIDE)
    else document.documentElement.removeAttribute(LODGE_ATTRIBUTE)
    document.dispatchEvent(new Event(CHANGE_EVENT))
}

/** Marks this visit as having entered the lodge, so that coming back to Home (after a reload) starts inside. */
export function markLodgeEntered(): void {
    try {
        sessionStorage.setItem(LODGE_ENTERED_KEY, LODGE_ENTERED_VALUE)
    } catch {
        // Storage may be blocked; the mark is only a convenience.
    }
}
