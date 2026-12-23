// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
    LODGE_ATTRIBUTE,
    LODGE_ENTERED_KEY,
    LODGE_ENTERED_VALUE,
    LODGE_ENTRANCE_SELECTOR,
    LODGE_OUTSIDE,
    LODGE_PRESSED_ATTRIBUTE,
    LODGE_READY_ATTRIBUTE,
    lodgeBootScript,
    lodgeViewOnLoad,
} from "@/lib/building/lodge"
import { FLOORS } from "@/lib/building/floors"
import { HOME_HREF, NAV_ITEMS } from "@/lib/constants"
import { VIEW_KEY, WALK_ATTRIBUTE, WALK_ON } from "@/lib/walk/view"

import { browserWith, closePage, openPage } from "./boot"

/**
 * Contract tests for the first screen of Home (lib/building/lodge.ts).
 *
 * The first screen (the lodge seen from outside) is shown only when <html> carries
 * data-lodge="outside". A script that runs before the first paint decides it:
 *   - the URL is Home and the visit has no "entered" mark in sessionStorage -> data-lodge="outside"
 *   - any other page -> no attribute, and the mark is set (coming back to Home starts inside)
 * The rule is a pure function, lodgeViewOnLoad(path, homePath, entered), and the script runs that rule.
 *
 * Reference: order.md AC-1・制約（属性を付けるのは描画の前に動くスクリプト）, Issue #356 受け入れ条件 2
 */

/** Runs the inline script the way the browser does: as standalone source, without module scope. */
function runBoot() {
    new Function(lodgeBootScript)()
}
const outside = () => document.documentElement.getAttribute(LODGE_ATTRIBUTE)
const goTo = (path: string) => window.history.replaceState(null, "", path)

// Every floor page and the group pages under them (the navigation and the doors of the lodge).
const OTHER_PAGES = [
    ...new Set([
        ...NAV_ITEMS.map((item) => item.href).filter((href) => href !== HOME_HREF),
        ...FLOORS.flatMap((floor) => floor.groups.map((group) => group.url)),
    ]),
]

beforeEach(() => {
    sessionStorage.clear()
    document.documentElement.removeAttribute(LODGE_ATTRIBUTE)
    document.documentElement.removeAttribute(LODGE_READY_ATTRIBUTE)
    goTo(HOME_HREF)
})
afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
    document.documentElement.removeAttribute(LODGE_ATTRIBUTE)
    goTo(HOME_HREF)
})

describe("HOME_HREF", () => {
    it("is the first navigation item", () => {
        expect(NAV_ITEMS[0].href).toBe(HOME_HREF)
    })
})

describe("lodgeViewOnLoad()", () => {
    it("shows the outside on Home when the visit has not entered yet, without setting the mark", () => {
        expect(lodgeViewOnLoad(HOME_HREF, HOME_HREF, false)).toEqual({ outside: true, markEntered: false })
    })

    it("does not show the outside on Home once the visit has entered", () => {
        expect(lodgeViewOnLoad(HOME_HREF, HOME_HREF, true).outside).toBe(false)
    })

    it.each(OTHER_PAGES)("does not show the outside on %s and sets the mark there", (path) => {
        expect(lodgeViewOnLoad(path, HOME_HREF, false)).toEqual({ outside: false, markEntered: true })
        expect(lodgeViewOnLoad(path, HOME_HREF, true).outside).toBe(false)
    })

    it("compares with the Home path it is given, not with a path written inside it", () => {
        expect(lodgeViewOnLoad("/lodge", "/lodge", false).outside).toBe(true)
        expect(lodgeViewOnLoad(HOME_HREF, "/lodge", false)).toEqual({ outside: false, markEntered: true })
    })
})

describe("lodgeBootScript", () => {
    it("puts data-lodge=\"outside\" on <html> on Home when nothing is marked", () => {
        runBoot()
        expect(outside()).toBe(LODGE_OUTSIDE)
        expect(sessionStorage.getItem(LODGE_ENTERED_KEY), "not marked before entering").toBeNull()
    })

    it("starts inside on Home when the visit is marked", () => {
        sessionStorage.setItem(LODGE_ENTERED_KEY, LODGE_ENTERED_VALUE)
        runBoot()
        expect(outside()).toBeNull()
    })

    it.each(OTHER_PAGES)("marks the visit and starts inside on %s", (path) => {
        goTo(path)
        runBoot()
        expect(outside()).toBeNull()
        expect(sessionStorage.getItem(LODGE_ENTERED_KEY)).toBe(LODGE_ENTERED_VALUE)
    })

    it("starts inside on Home after another page of the same visit was opened first", () => {
        goTo(FLOORS[0].url)
        runBoot()
        goTo(HOME_HREF)
        runBoot()
        expect(outside()).toBeNull()
    })

    it("does not throw when sessionStorage throws", () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new Error("blocked")
        })
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new Error("blocked")
        })
        expect(() => runBoot()).not.toThrow()
        goTo(FLOORS[0].url)
        document.documentElement.removeAttribute(LODGE_ATTRIBUTE)
        expect(() => runBoot()).not.toThrow()
        expect(outside(), "another page never shows the outside").toBeNull()
    })

    describe("before React runs the layer", () => {
        let layer: HTMLButtonElement
        beforeEach(() => {
            layer = document.createElement("button")
            layer.dataset.part = "lodge-entrance"
            document.body.append(layer)
        })
        afterEach(() => layer.remove())

        it("lets a press on the layer enter at once, so that failed scripts do not keep the visitor outside", () => {
            expect(layer.matches(LODGE_ENTRANCE_SELECTOR)).toBe(true)
            runBoot()
            expect(outside()).toBe(LODGE_OUTSIDE)
            layer.click()
            expect(outside()).toBeNull()
            expect(sessionStorage.getItem(LODGE_ENTERED_KEY)).toBe(LODGE_ENTERED_VALUE)
        })

        it("leaves presses to React once <html> is marked ready", () => {
            runBoot()
            document.documentElement.setAttribute(LODGE_READY_ATTRIBUTE, "")
            layer.click()
            expect(outside()).toBe(LODGE_OUTSIDE)
        })

        it("ignores presses outside the layer", () => {
            runBoot()
            document.body.click()
            expect(outside()).toBe(LODGE_OUTSIDE)
        })
    })
})

/** Which of the walk and the guidebook a page load shows. Reference: order.md AC-2・AC-3, Issue #416 */
describe("lodgeBootScript (the walk or the guidebook)", () => {
    const walk = () => document.documentElement.getAttribute(WALK_ATTRIBUTE)
    const setBrowser = (settings: Parameters<typeof browserWith>[0] = {}) =>
        Object.entries(browserWith(settings)).forEach(([name, value]) => vi.stubGlobal(name, value))
    const block = (storage: "sessionStorage" | "localStorage") =>
        vi.spyOn(window, storage, "get").mockImplementation(() => {
            throw new Error("blocked")
        })

    beforeEach(() => {
        localStorage.clear()
        setBrowser()
    })
    afterEach(() => {
        closePage()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
        localStorage.clear()
    })

    it.each([
        ["Home", HOME_HREF, WALK_ON],
        ["another page", FLOORS[0].url, null],
    ])("keeps what a visit from %s started with, through reloads and on every page", (_, first, expected) => {
        for (const path of [first, first, FLOORS[1].url, HOME_HREF, HOME_HREF]) {
            openPage(path)
            expect(walk(), path).toBe(expected)
        }
        expect(localStorage).toHaveLength(0)
    })

    it.each([
        ["guide", HOME_HREF, null],
        ["walk", FLOORS[0].url, WALK_ON],
        ["3d", HOME_HREF, WALK_ON],
        ["3d", FLOORS[0].url, null],
    ])("starts a new visit with %s kept on %s", (kept, path, expected) => {
        localStorage.setItem(VIEW_KEY, kept)
        openPage(path)
        expect([walk(), localStorage.getItem(VIEW_KEY)]).toEqual([expected, kept])
    })

    it.each([{ reducedMotion: true }, { webgl2: false }])("starts with the guidebook for %j unless the walk was chosen", (settings) => {
        setBrowser(settings)
        openPage(HOME_HREF)
        expect(walk()).toBeNull()
        localStorage.setItem(VIEW_KEY, "walk")
        openPage(HOME_HREF)
        expect(walk()).toBe(WALK_ON)
    })

    it("keeps the walk by a press on the first screen, and leaves a mark of the press for React", () => {
        const layer = document.body.appendChild(document.createElement("button"))
        layer.dataset.part = "lodge-entrance"
        openPage(HOME_HREF)
        const pressed = () => document.documentElement.hasAttribute(LODGE_PRESSED_ATTRIBUTE)
        expect([outside(), walk(), pressed()]).toEqual([LODGE_OUTSIDE, WALK_ON, false])
        layer.click()
        layer.remove()
        expect([outside(), walk(), pressed()]).toEqual([null, WALK_ON, true])
        expect(sessionStorage.getItem(LODGE_ENTERED_KEY)).toBe(LODGE_ENTERED_VALUE)
    })

    it.each([
        [HOME_HREF, false],
        [FLOORS[0].url, true],
    ])("leaves Home to React from the start only in a document of another page (%s)", (path, ready) => {
        openPage(path)
        expect(document.documentElement.hasAttribute(LODGE_READY_ATTRIBUTE)).toBe(ready)
    })

    it("decides by the page and the choice when sessionStorage is blocked", () => {
        block("sessionStorage")
        for (const [kept, path, expected] of [
            [null, HOME_HREF, WALK_ON],
            [null, FLOORS[0].url, null],
            ["guide", HOME_HREF, null],
            ["walk", FLOORS[0].url, WALK_ON],
        ] as const) {
            if (kept) localStorage.setItem(VIEW_KEY, kept)
            openPage(path)
            expect(walk(), `${kept} on ${path}`).toBe(expected)
        }
    })

    it.each([
        [HOME_HREF, WALK_ON],
        [FLOORS[0].url, null],
    ])("decides by the start of the visit when localStorage is blocked (from %s)", (first, expected) => {
        block("localStorage")
        for (const path of [first, HOME_HREF]) {
            openPage(path)
            expect(walk(), path).toBe(expected)
        }
    })
})
