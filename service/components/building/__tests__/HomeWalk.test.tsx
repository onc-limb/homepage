// @vitest-environment jsdom
import { act, StrictMode, type ComponentProps, type ReactElement, type ReactNode } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { LODGE_ENTER_MS, LODGE_FADE_START_MS } from "@/components/ds/motion-styles"
import type { SceneOptions, WalkScene } from "@/components/walk/scene"
import { browserWith, closePage, openPage } from "@/lib/building/__tests__/boot"
import { LODGE_ENTERED_KEY, LODGE_ENTERED_VALUE, LODGE_HEADING_ID, LODGE_PRESSED_ATTRIBUTE } from "@/lib/building/lodge"
import { VIEW_KEY, VISIT_START_KEY, WALK_ATTRIBUTE, WALK_ON } from "@/lib/walk/view"

/**
 * Home と歩く画面の切り替えの contract tests. Reference: order.md AC-3〜AC-12 と、続きの AC-2〜AC-10, Issue #416
 * head のスクリプトと app/page.tsx の Home をそのまま動かし、描画（scene.ts）だけを偽物にする。
 */

vi.mock("next/link", () => ({
    default: ({ children, ...props }: ComponentProps<"a">) => <a {...props}>{children}</a>,
}))

const createScene = vi.fn<(host: HTMLElement, options: SceneOptions) => WalkScene>()
const load = vi.fn<() => Promise<void>>()
const html = document.documentElement
let container: HTMLElement
let root: Root | undefined
let home: ReactElement

// ヘッダーとフッターは、ページを移っても残る
const Site = ({ children }: { children: ReactNode }) => (
    <>
        <header>header</header>
        {children}
        <footer>footer</footer>
    </>
)
const OTHER_PAGE = <main>another page</main>

const settle = () => act(async () => vi.dynamicImportSettled())
const show = async (page: ReactElement) => {
    root ??= createRoot(container)
    await act(async () => root!.render(<Site>{page}</Site>))
    await settle()
}
const click = (target: HTMLElement) => act(async () => target.click())
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))
const setBrowser = (settings: Parameters<typeof browserWith>[0]) =>
    Object.entries(browserWith(settings)).forEach(([name, value]) => vi.stubGlobal(name, value))

const find = (selector: string) => container.querySelector<HTMLElement>(selector)!
const entrance = () => find('[data-part="lodge-entrance"]')
const layer = () => find('[data-part="walk-layer"]')
const stage = () => layer().querySelector<HTMLElement>('[role="application"]')
const heading = () => document.getElementById(LODGE_HEADING_ID)
const button = (name: string, within = container) => {
    const found = Array.from(within.querySelectorAll("button")).filter(({ textContent }) => textContent?.trim() === name)
    expect(found, name).toHaveLength(1)
    return found[0]
}
const toGuide = () => click(button("攻略本", layer()))
const toWalk = async () => {
    await click(button("山荘を歩く"))
    await settle()
}
const enter = async () => {
    await click(entrance())
    await settle()
    await wait(LODGE_ENTER_MS)
}
// 1F の始まりからは、歩かずに階段に手が届く
const climbTo2F = async () => {
    setBrowser({ reducedMotion: true })
    await click(button("調べる（階段）"))
    await click(button("上の階へ（2F 経歴・技術）"))
}
// 歩かずに入口の扉に手が届く所から始める
const standAtDoor = () =>
    sessionStorage.setItem("onclimb-walk", JSON.stringify({ floor: "1f", position: { x: 741, y: 260 }, facing: { x: 1, y: 0 }, view: "inside" }))
const leaveByDoor = async () => {
    await click(Array.from(layer().querySelectorAll("button")).find(({ textContent }) => textContent?.startsWith("調べる"))!)
    await click(button("外に出る"))
}
const FAILURE = "3D を表示できなかったので、攻略本を開きました"
const failure = () => find('main [role="status"]')
const READ_OUT_MS = 1000 // 一言は、案内所が操作できるようになってから入る
const drawn = () => createScene.mock.lastCall![1]
const choice = () => localStorage.getItem(VIEW_KEY)
/** What is selected in the info center: the floor, the room and the search. */
const selected = () =>
    Array.from(find("main").querySelectorAll<HTMLElement>('button[aria-pressed="true"]')).map((el) => el.dataset.floor ?? el.getAttribute("aria-label") ?? el.textContent)

/** What lies on top: only that can be used, and the page scrolls only when nothing covers it. */
function expectTop(top: "outside" | "walk" | "guide") {
    const usable = [entrance(), layer(), find("header"), find("main"), find("footer")].map((el) => !el.closest("[inert]"))
    const isOutside = html.getAttribute("data-lodge") === "outside"
    expect(isOutside, "first screen").toBe(top === "outside")
    if (top === "outside") expect(usable, "only the first screen").toEqual([true, false, false, false, false])
    else expect(html.getAttribute(WALK_ATTRIBUTE), "walk").toBe(top === "walk" ? WALK_ON : null)
    if (top === "walk") expect(usable.slice(1), "only the walk").toEqual([true, false, false, false])
    if (top === "guide") expect(container.querySelectorAll("[inert]"), "nothing is locked").toHaveLength(0)
    expect(html.style.overflow, "scrolling").toBe(top === "guide" ? "" : "hidden")
}

beforeEach(async () => {
    vi.resetAllMocks()
    createScene.mockImplementation(() => ({ show: vi.fn(), pick: vi.fn(), dispose: vi.fn() }))
    load.mockResolvedValue()
    sessionStorage.clear()
    localStorage.clear()
    vi.stubGlobal("requestAnimationFrame", () => 1)
    vi.stubGlobal("cancelAnimationFrame", () => {})
    vi.stubGlobal("scrollTo", (first: ScrollToOptions | number, y?: number) => {
        html.scrollTop = (typeof first === "object" ? first.top : y) ?? html.scrollTop
    })
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    setBrowser({})
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    // 読み込みは 1 度しか起きないので、テストごとにモジュールを読み直す
    vi.resetModules()
    vi.doMock("@/components/walk/scene", async () => {
        await load()
        return { WALK_VIEW_LENGTH: 350, createScene }
    })
    home = await (await import("@/app/page")).default()
    container = document.body.appendChild(document.createElement("div"))
    root = undefined
})

afterEach(async () => {
    await act(async () => root?.unmount())
    container.remove()
    closePage()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe("entering from the first screen", () => {
    it("loads the walk from the press on, and shows it after the motion without keeping a choice", async () => {
        openPage("/")
        await show(home)
        expectTop("outside")
        expect([load.mock.calls.length, stage()]).toEqual([0, null])

        await click(entrance())
        await settle()
        expect(load).toHaveBeenCalledTimes(1)
        await wait(LODGE_FADE_START_MS)
        expectTop("outside")
        await wait(LODGE_ENTER_MS - LODGE_FADE_START_MS)
        expectTop("walk")
        expect([createScene.mock.calls.length, document.activeElement, choice()]).toEqual([1, stage(), null])
    })

    it("shows the guidebook as before when the visit started on another page, also after 「外から見る」", async () => {
        openPage("/1f")
        await show(OTHER_PAGE)
        await show(home)
        expectTop("guide")
        await click(button("外から見る"))
        expectTop("outside")
        await enter()
        expectTop("guide")
        expect([document.activeElement, choice(), load.mock.calls.length]).toEqual([heading(), null, 0])
    })
})

describe("switching", () => {
    it("locks what is under the top, and nothing else, through every switch, and keeps only what was chosen", async () => {
        openPage("/")
        await show(home)
        await enter()
        await toGuide()
        expectTop("guide")
        expect([choice(), stage(), document.activeElement]).toEqual(["guide", null, heading()])
        await toWalk()
        expectTop("walk")
        expect([choice(), document.activeElement]).toEqual(["walk", stage()])
        await toGuide()
        expectTop("guide")
        await click(button("外から見る"))
        expectTop("outside")
        await enter()
        expectTop("guide")
        expect([choice(), stage()]).toEqual(["guide", null])
    })

    it("opens the guidebook at its top on the floor of the walk, and walks on from the same place", async () => {
        openPage("/1f")
        await show(home)
        await click(find('main button[data-floor="3f"]'))
        await click(find('[data-floor-layer] button[aria-label^="3F "]'))
        await click(Array.from(find("main").querySelectorAll("button")).find(({ textContent }) => textContent?.includes("設計に関わるもの"))!)
        expect(selected()).toHaveLength(3)

        await toWalk()
        await climbTo2F()
        const { model, start } = drawn()
        html.scrollTop = 500
        await toGuide()
        expect([selected(), html.scrollTop, document.activeElement]).toEqual([["2f"], 0, heading()])

        await toWalk()
        expect(drawn()).toMatchObject({ model: { labels: model.labels }, start })
    })

    it("goes to the guidebook without the room and the search also while the walk is loading", async () => {
        let finish = () => {}
        load.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
        openPage("/1f")
        await show(home)
        await click(find('[data-floor-layer] button[aria-label^="1F "]'))
        expect(selected()).toHaveLength(2)
        await click(button("山荘を歩く"))
        expectTop("walk")
        await toGuide()
        finish()
        await settle()
        expectTop("guide")
        expect([selected().length, createScene.mock.calls.length]).toEqual([1, 0])
    })
})

describe("going out by the door", () => {
    it("shows the first screen alone and focused, and enters again at the start of 1F with the view of before", async () => {
        openPage("/")
        await show(home)
        await enter()
        const { start } = drawn()
        await show(OTHER_PAGE)
        standAtDoor()
        await show(home)
        expect(drawn().start).not.toMatchObject(start)
        const before = selected()

        await leaveByDoor()
        expectTop("outside")
        expect([document.activeElement, stage(), choice()]).toEqual([entrance(), null, null])
        createScene.mock.results.forEach(({ value }) => expect(value.dispose).toHaveBeenCalledTimes(1))

        await enter()
        expectTop("walk")
        expect(drawn().start).toMatchObject(start)
        expect(button("視点: 一人称")).toBeDefined()
        expect([document.activeElement, selected(), choice()]).toEqual([stage(), before, null])
    })

    it.each([
        ["a reload", async () => {
            await act(async () => root!.unmount())
            root = undefined
            openPage("/")
        }],
        ["another page", async () => {
            await show(OTHER_PAGE)
            expect([container.querySelectorAll("[inert]").length, html.style.overflow]).toEqual([0, ""])
            await wait(0)
        }],
    ])("shows the walk, as after 「外から見る」, when Home comes back after %s", async (_, move) => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        standAtDoor()
        openPage("/")
        await show(home)
        await enter()
        await leaveByDoor()
        await move()
        await show(home)
        expectTop("walk")
        expect(drawn().start).not.toMatchObject({ position: { x: 741, y: 260 } })
        expect(error).not.toHaveBeenCalled()
    })
})

describe("the line about a walk that failed", () => {
    it.each([
        ["loading", () => load.mockRejectedValue(new Error("offline"))],
        ["drawing", () => createScene.mockImplementation(() => { throw new Error("no WebGL") })],
    ])("comes into a place that was there before, once the guidebook can be used, after each failure of %s", async (_, fail) => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        fail()
        openPage("/")
        await show(home)
        const place = failure()
        const expectTold = async () => {
            expectTop("guide")
            expect(place.textContent, "not with the switch").toBe("")
            await wait(READ_OUT_MS)
            expect([failure(), place.textContent]).toEqual([place, FAILURE])
            const kept = [localStorage, sessionStorage].flatMap((storage) => Object.keys(storage))
            expect(kept.filter((name) => ![VIEW_KEY, VISIT_START_KEY, LODGE_ENTERED_KEY].includes(name)), "kept nowhere").toEqual([])
        }
        await enter()
        await expectTold()
        await toWalk()
        await expectTold()
    })

    it("goes away with the walk that opens after a failure, and stays away for 「攻略本」", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        createScene.mockImplementationOnce(() => { throw new Error("no WebGL") })
        openPage("/")
        await show(home)
        await enter()
        await wait(READ_OUT_MS)
        expect(failure().textContent).toBe(FAILURE)
        await toWalk()
        expectTop("walk")
        expect(failure().textContent).toBe("")
        await toGuide()
        await wait(READ_OUT_MS)
        expectTop("guide")
        expect(failure().textContent).toBe("")
    })

    it.each<[string, string, Parameters<typeof browserWith>[0]]>([
        ["a visit from another page", "/1f", {}],
        ["reduced motion", "/", { reducedMotion: true }],
        ["no WebGL2", "/", { webgl2: false }],
    ])("does not come when the guidebook is there from the start by %s", async (_, first, settings) => {
        setBrowser(settings)
        openPage(first)
        await show(OTHER_PAGE)
        await show(home)
        if (first === "/") await enter()
        await wait(READ_OUT_MS)
        expectTop("guide")
        expect(failure().textContent).toBe("")
    })
})

describe("when the walk cannot be drawn", () => {
    it.each([
        ["loading", null, () => load.mockRejectedValue(new Error("offline"))],
        ["WebGL", "walk", () => createScene.mockImplementation(() => { throw new Error("no WebGL") })],
    ])("shows the guidebook after the motion when %s fails, and leaves the choice (%s) as it is", async (_, kept, fail) => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        fail()
        if (kept) localStorage.setItem(VIEW_KEY, kept)
        openPage("/")
        await show(home)
        await click(entrance())
        await settle()
        expectTop("outside")
        await wait(LODGE_ENTER_MS)
        expectTop("guide")
        expect([document.activeElement, stage(), choice()]).toEqual([heading(), null, kept])
    })

    it("gives the scrolling back for the guidebook under the fading first screen when loading fails that late", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        let fail = (_: Error) => {}
        load.mockReturnValue(new Promise<void>((_, reject) => (fail = reject)))
        openPage("/")
        await show(home)
        await click(entrance())
        await wait(LODGE_FADE_START_MS)
        expectTop("outside")
        fail(new Error("offline"))
        await settle()
        expect([html.getAttribute(WALK_ATTRIBUTE), html.style.overflow]).toEqual([null, ""])
        await wait(LODGE_ENTER_MS - LODGE_FADE_START_MS)
        expectTop("guide")
    })

    it("shows the guidebook, unlocked and focused, when drawing fails while the walk is on top", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        let finish = () => {}
        load.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
        createScene.mockImplementation(() => { throw new Error("no WebGL") })
        openPage("/1f")
        await show(home)
        expectTop("guide")
        await click(button("山荘を歩く"))
        expectTop("walk")
        expect(stage()).not.toBeNull()
        expect([document.activeElement, choice()]).toEqual([stage(), "walk"])

        finish()
        await settle()
        expectTop("guide")
        expect([document.activeElement, stage(), choice()]).toEqual([heading(), null, "walk"])
    })
})

describe("leaving Home and coming back", () => {
    it("locks nothing on another page, and goes on from the floor, the place and the view", async () => {
        openPage("/")
        await show(home)
        await enter()
        await climbTo2F()
        const { model, start } = drawn()
        await click(button("視点: 斜め上から"))

        await show(OTHER_PAGE)
        expect([container.querySelectorAll("[inert]").length, html.style.overflow]).toEqual([0, ""])
        await show(home)
        expectTop("walk")
        expect(drawn()).toMatchObject({ model: { labels: model.labels }, start })
        expect(button("視点: 一人称")).toBeDefined()
        expect(document.activeElement).toBe(stage())
    })

    it.each([
        ["/", "walk"],
        ["/1f", "walk"],
        ["/", "guide"],
    ] as const)("moves the focus by a move inside the site only to the walk (from %s with %s)", async (first, view) => {
        localStorage.setItem(VIEW_KEY, view)
        openPage(first)
        if (first === "/") {
            await show(home)
            expect(document.activeElement, "first opened").toBe(document.body)
        }
        await show(OTHER_PAGE)
        await wait(0)
        await show(home)
        expectTop(view)
        expect(document.activeElement).toBe(view === "walk" ? stage() : document.body)
    })

    it("does not go on with the motion of entering that was left", async () => {
        openPage("/")
        await show(home)
        await click(entrance())
        await show(OTHER_PAGE)
        await wait(LODGE_ENTER_MS)
        expect([container.querySelectorAll("[inert]").length, html.style.overflow]).toEqual([0, ""])
        await show(home)
        expectTop("walk")
        expect(entrance().style.opacity).toBe("")
        expect(document.activeElement).toBe(stage())
    })
})

describe("the HTML before React", () => {
    const serve = () => (container.innerHTML = renderToString(<Site>{home}</Site>))

    const onRecoverableError = vi.fn()
    const hydrate = async (isStrict = false) => {
        const page = <Site>{home}</Site>
        await act(async () => void (root = hydrateRoot(container, isStrict ? <StrictMode>{page}</StrictMode> : page, { onRecoverableError })))
        await settle()
    }
    const views = () => [html.getAttribute("data-lodge"), html.getAttribute(WALK_ATTRIBUTE)]

    it("keeps the walk by a press on the first screen, opens the guidebook by 「攻略本」, and keeps no choice", async () => {
        serve()
        const guidebook = find("main").innerHTML
        for (const lodge of ["outside", null]) {
            openPage("/")
            expect(views()).toEqual([lodge, WALK_ON])
            if (lodge) entrance().click()
            expect(views()).toEqual([null, WALK_ON])
            expect(layer().textContent).toContain("山荘の扉を開けています…")
            button("攻略本", layer()).click()
            expectTop("guide")
            expect([choice(), find("main").innerHTML]).toEqual([null, guidebook])
        }
    })

    it.each([false, true])("goes on to the walk, focused, after an early press on the first screen (StrictMode: %s)", async (isStrict) => {
        openPage("/")
        serve()
        entrance().click()
        await hydrate(isStrict)
        expectTop("walk")
        expect([createScene.mock.calls.length, document.activeElement, choice()]).toEqual([1, stage(), null])
        expect(html.hasAttribute(LODGE_PRESSED_ATTRIBUTE), "used once").toBe(false)
        expect(onRecoverableError).not.toHaveBeenCalled()
    })

    it.each([
        ["the first screen, with reduced motion", true, () => entrance().click()],
        ["the first screen and then 「攻略本」", false, () => [entrance(), button("攻略本", layer())].forEach((target) => target.click())],
    ])("stays in the guidebook after early presses on %s", async (_, reducedMotion, press) => {
        setBrowser({ reducedMotion })
        openPage("/")
        serve()
        press()
        expectTop("guide")
        await hydrate()
        await wait(READ_OUT_MS)
        expectTop("guide")
        expect([stage(), document.activeElement, choice(), failure().textContent]).toEqual([null, document.body, null, ""])
    })

    it.each([false, true])("becomes the walk after a reload inside the lodge, with the door shown and the focus left alone (StrictMode: %s)", async (isStrict) => {
        openPage("/")
        serve()
        entrance().click()
        openPage("/")
        await hydrate(isStrict)
        expectTop("walk")
        expect([createScene.mock.calls.length, document.activeElement]).toEqual([1, document.body])
        expect(button("山荘を歩く").closest(".hidden, .invisible")).toBeNull()
        expect(onRecoverableError).not.toHaveBeenCalled()
    })
})

describe("the double run of effects in development", () => {
    // hydrateRoot runs them once even in StrictMode; createRoot runs them twice
    it("does not take the first opening for a move inside the site", async () => {
        sessionStorage.setItem(LODGE_ENTERED_KEY, LODGE_ENTERED_VALUE)
        openPage("/")
        root = createRoot(container)
        await act(async () => root!.render(<StrictMode><Site>{home}</Site></StrictMode>))
        await settle()
        expectTop("walk")
        expect(document.activeElement).toBe(document.body)
    })
})

describe("the new switches mixed with the ones before", () => {
    it("stays outside for the rest of a double click or a held Enter that led there", async () => {
        standAtDoor()
        openPage("/")
        await show(home)
        await enter()
        await leaveByDoor()
        const held = new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true })
        await act(async () => {
            entrance().dispatchEvent(new MouseEvent("click", { detail: 2, bubbles: true }))
            entrance().dispatchEvent(held)
        })
        await wait(LODGE_ENTER_MS)
        expect(held.defaultPrevented).toBe(true)
        expectTop("outside")
        await act(async () => void entrance().dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true })))
        await settle()
        await wait(LODGE_ENTER_MS)
        expectTop("walk")
    })

    it("locks only what is under the top from an early press on", async () => {
        standAtDoor()
        openPage("/")
        container.innerHTML = renderToString(<Site>{home}</Site>)
        entrance().click()
        await act(async () => void (root = hydrateRoot(container, <Site>{home}</Site>)))
        await settle()
        expectTop("walk")
        await leaveByDoor()
        expectTop("outside")
        await enter()
        expectTop("walk")
        await toGuide()
        expectTop("guide")
        await click(button("外から見る"))
        expectTop("outside")
        await enter()
        expectTop("guide")
    })

    it("locks only what is under the top from a failure on, and nothing on another page", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        createScene.mockImplementationOnce(() => { throw new Error("no WebGL") })
        standAtDoor()
        openPage("/")
        await show(home)
        await enter()
        await wait(READ_OUT_MS)
        expectTop("guide")
        await click(button("外から見る"))
        expectTop("outside")
        await enter()
        expectTop("guide")
        await toWalk()
        expectTop("walk")
        await leaveByDoor()
        expectTop("outside")
        await show(OTHER_PAGE)
        expect([container.querySelectorAll("[inert]").length, html.style.overflow]).toEqual([0, ""])
    })
})
