import type { FloorId } from "@/lib/building/floors"
import { LODGE_ATTRIBUTE, LODGE_ENTERED_KEY, LODGE_ENTERED_VALUE, LODGE_OUTSIDE } from "@/lib/building/lodge"
import { VIEW_KEY, WALK_ATTRIBUTE, WALK_ON, type WalkView } from "@/lib/walk/view"

// <html data-lodge="outside"> is the one source of truth of whether the first screen of Home is shown:
// lodgeBootScript sets it before the first paint, and this module reads, changes and announces it.
// <html data-walk="on"> is the same for the walk, which lies under the first screen.
const CHANGE_EVENT = "lodgechange"
const FLOOR_EVENT = "walkfloor"

const announce = () => document.dispatchEvent(new Event(CHANGE_EVENT))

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
    announce()
}

export function isWalkOn(): boolean {
    return document.documentElement.getAttribute(WALK_ATTRIBUTE) === WALK_ON
}

function setWalk(on: boolean): void {
    if (on) document.documentElement.setAttribute(WALK_ATTRIBUTE, WALK_ON)
    else document.documentElement.removeAttribute(WALK_ATTRIBUTE)
    announce()
}

// Whether the motion of entering is running: the walk starts to load from the press on.
let entering = false

export function isLodgeEntering(): boolean {
    return entering
}

export function setLodgeEntering(value: boolean): void {
    entering = value
    announce()
}

/** Marks this visit as having entered the lodge, so that coming back to Home (after a reload) starts inside. */
export function markLodgeEntered(): void {
    try {
        sessionStorage.setItem(LODGE_ENTERED_KEY, LODGE_ENTERED_VALUE)
    } catch {
        // Storage may be blocked; the mark is only a convenience.
    }
}

// Set by a press that changes what is on top: the focus then goes to what shows (the control the visitor
// pressed is now hidden or inert). Not set on the first load, where the browser keeps the focus.
let focusOnShow = false

export function focusNextShown(): void {
    focusOnShow = true
}

/** Whether what is on top should take the focus now that it shows; asking clears it. */
export function takeFocusOnShow(): boolean {
    const take = focusOnShow
    focusOnShow = false
    return take
}

/** 「外から見る」 and 「外に出る」: back to the first screen, with the focus on it. */
export function leaveLodge(): void {
    focusNextShown()
    setLodgeOutside(true)
}

function keepChoice(view: WalkView): void {
    try {
        localStorage.setItem(VIEW_KEY, view)
    } catch {
        // Storage may be blocked; the choice then lasts as long as the page.
    }
}

// Kept for this page alone, never stored: a reload forgets that the walk failed.
let walkFailed = false

/** Whether the info center is to say that it was opened because the walk failed. */
export function isWalkFailureShown(): boolean {
    return walkFailed && !isLodgeOutside()
}

/** 「山荘を歩く」. */
export function showWalk(): void {
    keepChoice("walk")
    focusNextShown()
    walkFailed = false
    setWalk(true)
}

/** 「攻略本」: the info center at the top of the page, with no room and no search selected. */
export function showGuide(): void {
    keepChoice("guide")
    tellWalkFloor(null)
    focusNextShown()
    setWalk(false)
    window.scrollTo(0, 0)
}

/** The walk cannot be drawn: the guidebook, without touching what the visitor chose. */
export function fallBackToGuide(takeFocus: boolean): void {
    if (takeFocus) focusNextShown()
    walkFailed = true
    setWalk(false)
}

/** Tells the info center the floor the visitor stands on (null: keep its floor), to be selected alone. */
export function tellWalkFloor(floor: FloorId | null): void {
    document.dispatchEvent(new CustomEvent(FLOOR_EVENT, { detail: floor }))
}

export function subscribeWalkFloor(onFloor: (floor: FloorId | null) => void): () => void {
    const listener = (event: Event) => onFloor((event as CustomEvent<FloorId | null>).detail)
    document.addEventListener(FLOOR_EVENT, listener)
    return () => document.removeEventListener(FLOOR_EVENT, listener)
}
