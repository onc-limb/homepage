// @vitest-environment jsdom
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Entry } from "@/lib/building/entries"
import { lodgeEntrance } from "@/lib/building/exterior"
import { FLOORS, findGroup, toVirtualPath, type FloorId, type GroupSlug } from "@/lib/building/floors"
import { buildGuideFloorData, type GuideFloorData } from "@/lib/building/guide"
import { layoutFloor, type FloorLayout } from "@/lib/building/layout"
import {
    LODGE_ATTRIBUTE,
    LODGE_ENTERED_KEY,
    LODGE_READY_ATTRIBUTE,
    LODGE_ENTERED_VALUE,
    LODGE_HEADING_ID,
    LODGE_OUTSIDE,
} from "@/lib/building/lodge"
import { runSearches } from "@/lib/building/searches"
import { LODGE_NAME } from "@/lib/seo"

import { guidePcs } from "@/components/ds/__tests__/render"
import { FOCUS_RING_INSET } from "@/components/ds/focus-styles"
import {
    ENTRANCE_FADE_TRANSITION,
    LODGE_ENTER_MS,
    LODGE_FADE_START_MS,
    PREFERS_REDUCED_MOTION_QUERY,
} from "@/components/ds/motion-styles"
import { Page } from "@/components/ds/Page"

import { HomeInfoCenter } from "../HomeInfoCenter"
import { LodgeEntrance } from "../LodgeEntrance"

vi.mock("next/link", () => ({
    default: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}))

/**
 * LodgeEntrance contract tests (the first screen of Home) with the info center it opens onto.
 *
 * The first screen is a full-screen layer over Home: one <button> holding the title (LODGE_NAME), the
 * exterior (LodgeExterior) and one line. It is in the HTML from the start and shown by CSS only while
 * <html> carries data-lodge="outside" (set before the first paint by lodgeBootScript).
 *   - while outside: everything outside the layer is inert and the page does not scroll
 *   - pressing it: zoom to the door (the exterior reads lodgeEntrance), the door opens, the layer fades;
 *     after LODGE_ENTER_MS the attribute goes, the visit is marked in sessionStorage, the info center shows 1F
 *     and the focus moves to the heading of the info center (the h1 with id LODGE_HEADING_ID)
 *   - prefers-reduced-motion: the same end state at once, with no motion at all
 *   - 「外から見る」 on the info center (HomeInfoCenter): back to the first screen, 1F, no search
 *
 * Reference: order.md AC-2〜AC-5・制約（層の中身・入る動き・案内所の状態）, Issue #356 受け入れ条件 1・3
 */

// ---- fixture ----

let serial = 0
const paper = (group: GroupSlug, room: string, title: string): Entry => {
    const g = findGroup(group)
    return {
        path: `${toVirtualPath(g.url)}/${room}/${serial++}.md`,
        floor: g.floor,
        group,
        room,
        title,
        excerpt: `${title} line`,
        href: g.url,
        tags: [],
    }
}

const ENTRIES: Entry[] = [
    paper("profile", "profile", "自己紹介"),
    paper("histories", "histories", "AI 開発"),
    paper("portfolios", "portfolios", "作品 1"),
]
const onFloor = (id: FloorId) => ENTRIES.filter((entry) => entry.floor === id)
const LAYOUTS = Object.fromEntries(FLOORS.map((floor) => [floor.id, layoutFloor(floor, onFloor(floor.id))])) as Record<
    FloorId,
    FloorLayout
>
const GUIDES = Object.fromEntries(
    FLOORS.map((floor) => [floor.id, buildGuideFloorData(LAYOUTS[floor.id], onFloor(floor.id))])
) as Record<FloorId, GuideFloorData>
const SEARCHES = runSearches(ENTRIES)

const LINE = "建物を押すと、中に入ります"
const LEAVE_LABEL = "外から見る"
const TREE_LABEL = "建物の構成を見る"

/** Home as app/page.tsx puts it together: the first screen, then <main> with the page and the info center. */
function Home() {
    return (
        <>
            <LodgeEntrance />
            <main>
                <Page title={LODGE_NAME} titleId={LODGE_HEADING_ID}>
                    <HomeInfoCenter layouts={LAYOUTS} guides={GUIDES} searches={SEARCHES} />
                </Page>
            </main>
        </>
    )
}

// ---- DOM helpers ----

const html = () => document.documentElement
const isOutside = () => html().getAttribute(LODGE_ATTRIBUTE) === LODGE_OUTSIDE
const entered = () => sessionStorage.getItem(LODGE_ENTERED_KEY)

function entrance(root: Element): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-part="lodge-entrance"]'))
    expect(found, "one first screen").toHaveLength(1)
    return found[0]
}
const exteriors = (root: Element) => Array.from(root.querySelectorAll<HTMLElement>('[data-part="lodge-exterior"]'))

function guideButton(root: Element, id: FloorId): HTMLButtonElement {
    const found = root.querySelector<HTMLButtonElement>(`[role="group"][aria-label="階"] button[data-floor="${id}"]`)
    expect(found, `guide ${id}`).not.toBeNull()
    return found!
}
const selectedFloors = (root: Element) =>
    FLOORS.map((floor) => floor.id).filter((id) => guideButton(root, id).getAttribute("aria-pressed") === "true")

function pc(root: Element): HTMLElement {
    const pcs = guidePcs(root)
    expect(pcs, "one guide PC").toHaveLength(1)
    return pcs[0]
}
function pcControl(root: Element, text: string): HTMLElement {
    const found = Array.from(pc(root).querySelectorAll<HTMLElement>("a, button")).filter(
        (el) => el.textContent?.trim() === text
    )
    expect(found, `PC control 「${text}」`).toHaveLength(1)
    return found[0]
}
const searchButtons = (root: Element) => Array.from(pc(root).querySelectorAll<HTMLButtonElement>("button[aria-pressed]"))
const searchButton = (root: Element, label: string) => {
    const found = searchButtons(root).filter((b) => b.textContent?.includes(label))
    expect(found, label).toHaveLength(1)
    return found[0]
}

/** A CSS value as jsdom keeps it, so that a written value compares with a named one. */
function cssValue(property: "transition" | "transform", value: string): string {
    const probe = document.createElement("div")
    probe.style[property] = value
    return probe.style[property]
}

/** Stubs the OS motion setting; only the reduced-motion query can match. */
function stubReducedMotion(reduce: boolean) {
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: reduce && query === PREFERS_REDUCED_MOTION_QUERY,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
    }))
}

// ---- server-rendered HTML ----

describe("LodgeEntrance (HTML)", () => {
    const drawn = () => {
        const container = document.createElement("div")
        container.innerHTML = renderToStaticMarkup(<LodgeEntrance />)
        return container
    }

    it("is one native button covering the screen over the header, opaque on the page colour", () => {
        const container = drawn()
        const button = entrance(container)
        expect(container.children, "the button is the whole layer").toHaveLength(1)
        expect(button.tagName).toBe("BUTTON")
        expect(button.getAttribute("type")).toBe("button")
        for (const cls of ["fixed", "inset-0", "z-ds-lodge", "bg-ds-bg"]) {
            expect(button.classList.contains(cls), cls).toBe(true)
        }
        expect(
            Array.from(button.classList).filter((c) => /^text-ds-/.test(c)).length,
            "sets its own text colour (no inheritance from the legacy base CSS)"
        ).toBeGreaterThan(0)
    })

    it("is hidden by CSS and shown only by the lodge-outside variant", () => {
        const button = entrance(drawn())
        expect(button.classList.contains("hidden"), "hidden").toBe(true)
        expect(
            Array.from(button.classList).some((c) => c.startsWith("lodge-outside:") && /:(flex|block|grid)$/.test(c)),
            "lodge-outside:flex (or block / grid)"
        ).toBe(true)
        expect(
            Array.from(button.classList).filter((c) => /^(flex|block|grid|inline|inline-flex|inline-block)$/.test(c)),
            "no display class that shows it without the attribute"
        ).toEqual([])
    })

    it("holds the title, the exterior and the one line, and nothing else", () => {
        const button = entrance(drawn())
        expect(button.textContent).toBe(`${LODGE_NAME}${LINE}`)
        expect(exteriors(button).length, "the exterior").toBeGreaterThan(0)
        expect(button.querySelector("a, button, input, h1, h2, h3, [tabindex]"), "nothing else to press or read as a heading").toBeNull()
        const title = Array.from(button.querySelectorAll<HTMLElement>("*")).find((el) => el.textContent === LODGE_NAME)
        const line = Array.from(button.querySelectorAll<HTMLElement>("*")).find((el) => el.textContent === LINE)
        expect(title, "title element").toBeDefined()
        expect(line, "line element").toBeDefined()
        expect(Array.from(title!.classList).some((c) => /^text-ds-fg$/.test(c)), "title colour").toBe(true)
        expect(Array.from(line!.classList).some((c) => /^text-ds-fg-muted$/.test(c)), "line colour").toBe(true)
        expect(button.getAttribute("aria-label"), "named by its own text").toBeNull()
    })

    it("does not move before it is pressed", () => {
        const button = entrance(drawn())
        expect(button.getAttribute("style") ?? "", "layer").not.toMatch(/opacity|transition|transform/)
        for (const root of exteriors(button)) expect(root.style.transform, "exterior").toBe("")
    })
})

// ---- interactive ----

describe("LodgeEntrance (interactive)", () => {
    let container: HTMLDivElement
    let outsideOfContainer: HTMLDivElement
    let root: Root

    const mount = async () => {
        await act(async () => root.render(<Home />))
    }
    const click = async (el: HTMLElement) => {
        await act(async () => el.click())
    }
    const advance = async (ms: number) => {
        await act(async () => {
            vi.advanceTimersByTime(ms)
        })
    }
    const main = () => container.querySelector("main")!
    const heading = () => document.getElementById(LODGE_HEADING_ID)

    /** While outside: everything around the layer is inert, the layer itself is not, the page does not scroll. */
    function expectOutsideLocks({ scroll = true }: { scroll?: boolean } = {}) {
        expect(isOutside(), "attribute").toBe(true)
        expect(main().hasAttribute("inert"), "main inert").toBe(true)
        expect(outsideOfContainer.hasAttribute("inert"), "a sibling higher up (the header) inert").toBe(true)
        expect(entrance(container).hasAttribute("inert"), "the layer is not inert").toBe(false)
        expect(container.hasAttribute("inert"), "the layer's ancestors are not inert").toBe(false)
        expect(html().style.overflow, scroll ? "no scrolling" : "scrolling is back").toBe(scroll ? "hidden" : "")
    }

    /** Inside: the attribute is gone, nothing is inert, scrolling is back. */
    function expectInside() {
        expect(isOutside(), "attribute").toBe(false)
        expect(html().hasAttribute(LODGE_ATTRIBUTE), "no attribute at all").toBe(false)
        expect(document.querySelectorAll("[inert]"), "nothing inert").toHaveLength(0)
        expect(html().style.overflow, "scrolling is back").toBe("")
    }

    beforeEach(() => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
        vi.useFakeTimers()
        stubReducedMotion(false)
        sessionStorage.clear()
        html().removeAttribute(LODGE_ATTRIBUTE)
        html().style.overflow = ""
        outsideOfContainer = document.createElement("div")
        outsideOfContainer.textContent = "header"
        document.body.append(outsideOfContainer)
        container = document.createElement("div")
        document.body.append(container)
        root = createRoot(container)
    })

    afterEach(async () => {
        await act(async () => root.unmount())
        container.remove()
        outsideOfContainer.remove()
        vi.useRealTimers()
        vi.unstubAllGlobals()
        sessionStorage.clear()
        html().removeAttribute(LODGE_ATTRIBUTE)
        html().style.overflow = ""
    })

    it("locks everything under the layer while outside", async () => {
        html().setAttribute(LODGE_ATTRIBUTE, LODGE_OUTSIDE)
        await mount()
        expectOutsideLocks()
        expect(entered(), "not marked before entering").toBeNull()
    })

    it("does not lock anything when Home starts inside", async () => {
        await mount()
        expectInside()
    })

    it("zooms to the door, opens it and fades, then enters: attribute gone, marked, 1F, focus on the heading", async () => {
        html().setAttribute(LODGE_ATTRIBUTE, LODGE_OUTSIDE)
        await mount()
        expectOutsideLocks()

        await click(entrance(container))
        // The motion is running: the exterior reads its zoom from lodgeEntrance, the layer fades.
        const layer = entrance(container)
        expect(layer.style.opacity, "the layer fades").toBe("0")
        expect(layer.style.transition, "with the named fade").toBe(cssValue("transition", ENTRANCE_FADE_TRANSITION))
        const drawn = exteriors(layer)
        expect(drawn.length).toBeGreaterThan(0)
        for (const exterior of drawn) {
            const size = exterior.getAttribute("data-size") as "narrow" | "wide"
            expect(exterior.style.transform, `${size} zoom`).toBe(cssValue("transform", `scale(${lodgeEntrance(size).scale})`))
        }
        // The scrollbar comes back when the fade starts, while the layer is still opaque; the rest stays locked.
        await advance(LODGE_FADE_START_MS - 1)
        expectOutsideLocks()
        await advance(1)
        expectOutsideLocks({ scroll: false })
        // Not inside before the motion ends.
        await advance(LODGE_ENTER_MS - LODGE_FADE_START_MS - 1)
        expectOutsideLocks({ scroll: false })
        expect(entered(), "not marked during the motion").toBeNull()

        await advance(1)
        expectInside()
        expect(entered()).toBe(LODGE_ENTERED_VALUE)
        expect(selectedFloors(container), "the info center shows 1F").toEqual(["1f"])
        expect(heading()?.tagName).toBe("H1")
        expect(heading()?.textContent).toBe(LODGE_NAME)
        expect(document.activeElement, "focus on the heading of the info center").toBe(heading())
        // The layer is back to its still state, hidden by CSS again.
        expect(entrance(container).getAttribute("style") ?? "").not.toMatch(/opacity|transition/)
    })

    it("ignores a second press during the motion", async () => {
        html().setAttribute(LODGE_ATTRIBUTE, LODGE_OUTSIDE)
        await mount()
        await click(entrance(container))
        await advance(LODGE_ENTER_MS / 2)
        await click(entrance(container))
        await advance(LODGE_ENTER_MS - LODGE_ENTER_MS / 2)
        expectInside()
        expect(document.activeElement).toBe(heading())
    })

    it("does nothing when pressed while inside", async () => {
        await mount()
        await click(entrance(container))
        await advance(LODGE_ENTER_MS)
        expectInside()
        expect(entered(), "pressing the hidden layer does not mark").toBeNull()
        expect(entrance(container).getAttribute("style") ?? "").not.toMatch(/opacity|transition/)
    })

    it("switches at once and without any motion under prefers-reduced-motion", async () => {
        stubReducedMotion(true)
        html().setAttribute(LODGE_ATTRIBUTE, LODGE_OUTSIDE)
        await mount()
        const layer = entrance(container)
        const watched = () => [layer, ...exteriors(layer), ...Array.from(layer.querySelectorAll<HTMLElement>('[data-part="door-leaf"]'))]
        const seen: string[] = []
        const observer = new MutationObserver((records) => {
            for (const record of records) seen.push((record.target as HTMLElement).getAttribute("style") ?? "")
        })
        for (const el of watched()) observer.observe(el, { attributes: true, attributeFilter: ["style"] })

        await click(layer)
        // No timer is advanced.
        expectInside()
        expect(entered()).toBe(LODGE_ENTERED_VALUE)
        expect(selectedFloors(container)).toEqual(["1f"])
        expect(document.activeElement).toBe(heading())

        seen.push(...observer.takeRecords().map((r) => (r.target as HTMLElement).getAttribute("style") ?? ""))
        observer.disconnect()
        for (const style of [...seen, ...watched().map((el) => el.getAttribute("style") ?? "")]) {
            expect(style, "no zoom, fade or motion at any time").not.toMatch(/opacity|transition|scale\(/)
        }
    })

    it("goes back outside with 「外から見る」 on 1F with no search, and enters again from there", async () => {
        html().setAttribute(LODGE_ATTRIBUTE, LODGE_OUTSIDE)
        await mount()
        await click(entrance(container))
        await advance(LODGE_ENTER_MS)
        expectInside()

        // Move away from the first state: 3F and the tree (a search that keeps 「外から見る」).
        await click(guideButton(container, "3f"))
        await click(searchButton(container, TREE_LABEL))
        expect(selectedFloors(container)).toEqual(["3f"])
        expect(searchButton(container, TREE_LABEL).getAttribute("aria-pressed")).toBe("true")

        await click(pcControl(container, LEAVE_LABEL))
        expectOutsideLocks()
        expect(selectedFloors(container), "back to 1F").toEqual(["1f"])
        expect(
            searchButtons(container).map((b) => b.getAttribute("aria-pressed")),
            "no search"
        ).toEqual(searchButtons(container).map(() => "false"))

        await click(entrance(container))
        await advance(LODGE_ENTER_MS)
        expectInside()
        expect(selectedFloors(container)).toEqual(["1f"])
        expect(document.activeElement).toBe(heading())
    })

    it("releases the locks, drops the pending entry and leaves inside when Home goes away during the motion", async () => {
        html().setAttribute(LODGE_ATTRIBUTE, LODGE_OUTSIDE)
        await mount()
        await click(entrance(container))
        await act(async () => root.unmount())
        root = createRoot(container)

        expect(document.querySelectorAll("[inert]"), "nothing inert").toHaveLength(0)
        expect(html().style.overflow, "scrolling is back").toBe("")
        expect(document.activeElement, "nothing to focus").not.toBe(heading())
        await advance(0)
        // Left Home while outside: coming back inside the site starts inside.
        expect(html().hasAttribute(LODGE_ATTRIBUTE), "attribute gone").toBe(false)
        expect(entered(), "marked by leaving").toBe(LODGE_ENTERED_VALUE)
        await advance(LODGE_ENTER_MS)
        expect(html().hasAttribute(LODGE_ATTRIBUTE), "the pending entry did not come back").toBe(false)
    })

    it("leaves inside when Home goes away after 「外から見る」", async () => {
        sessionStorage.setItem(LODGE_ENTERED_KEY, LODGE_ENTERED_VALUE)
        await mount()
        await click(pcControl(container, LEAVE_LABEL))
        expectOutsideLocks()
        await act(async () => root.unmount())
        root = createRoot(container)
        await advance(0)
        expect(html().hasAttribute(LODGE_ATTRIBUTE)).toBe(false)
        await mount()
        expectInside()
    })

    it("keeps the layer through a remount within one commit (React's development double run)", async () => {
        html().setAttribute(LODGE_ATTRIBUTE, LODGE_OUTSIDE)
        await act(async () =>
            root.render(
                <StrictMode>
                    <Home />
                </StrictMode>
            )
        )
        await advance(0)
        expectOutsideLocks()
    })

    it("draws its focus ring inside, since it fills the screen", async () => {
        await mount()
        expect(entrance(container).className).toContain(FOCUS_RING_INSET)
    })

    it("moves the focus to the layer after 「外から見る」 (the pressed control is now inert)", async () => {
        sessionStorage.setItem(LODGE_ENTERED_KEY, LODGE_ENTERED_VALUE)
        await mount()
        await click(pcControl(container, LEAVE_LABEL))
        expect(document.activeElement).toBe(entrance(container))
    })

    it("does not take the focus on the first load", async () => {
        html().setAttribute(LODGE_ATTRIBUTE, LODGE_OUTSIDE)
        await mount()
        expect(document.activeElement).not.toBe(entrance(container))
    })

    it("marks <html> as ready, so that the boot script's fallback stands down", async () => {
        html().removeAttribute(LODGE_READY_ATTRIBUTE)
        await mount()
        expect(html().hasAttribute(LODGE_READY_ATTRIBUTE)).toBe(true)
    })
})
