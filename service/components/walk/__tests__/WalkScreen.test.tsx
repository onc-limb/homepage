// @vitest-environment jsdom
import { act, useState, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CONTACT_DOOR } from "@/components/ds/contact-door"
import { isExternalHref } from "@/components/ds/href"
import { STAIRS_COVER_TRANSITION } from "@/components/ds/motion-styles"
import { getEntries } from "@/lib/building/entries"
import { findFloor, FLOORS, type FloorId } from "@/lib/building/floors"
import { layoutFloor, type Point } from "@/lib/building/layout"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildModel } from "@/lib/walk/model"
import { buildProps, propInReach, type Prop } from "@/lib/walk/props"
import { readWalkSave } from "@/lib/walk/save"
import { buildWorld, isBlocked } from "@/lib/walk/world"

import type { SceneOptions, WalkScene } from "../scene"
import type { WalkScreen as WalkScreenType } from "../WalkScreen"

/**
 * WalkScreen contract tests. Reference: order.md AC-1〜AC-10, Issue #414 / AC-1〜AC-5・AC-7〜AC-9, Issue #415
 * 描画（scene.ts）だけを偽物にし、本物の game と 5 つの階の実データで、画面から見えることを確かめる。
 * vitest では getSkills() が [] を返すため、props.test.ts と同じく、本物の md を読む関数に置き換える。
 */

vi.mock("@/lib/skills", async (importOriginal) => {
    const [actual, fs, path] = await Promise.all([importOriginal<typeof import("@/lib/skills")>(), import("node:fs"), import("node:path")])
    const root = path.resolve(__dirname, "../../../docs/skills")
    const files = fs.readdirSync(root, { recursive: true, encoding: "utf-8" }).filter((file) => file.endsWith(".md"))
    const sources = files.map((file) => ({ key: `./${file}`, raw: fs.readFileSync(path.join(root, file), "utf-8") }))
    return { ...actual, getSkills: () => actual.parseSkillSources(sources) }
})
vi.mock("next/link", () => ({
    default: ({ children, ...props }: ComponentProps<"a">) => <a {...props}>{children}</a>,
}))

const allEntries = await getEntries()
const FLOOR_DATA = FLOORS.map((floor) => {
    const entries = allEntries.filter((entry) => entry.floor === floor.id)
    const layout = layoutFloor(floor, entries)
    const props = buildProps(layout, entries)
    return { layout, props, furniture: buildFurniture(layout, props) }
})
const WORLDS = new Map(
    FLOOR_DATA.map(({ layout, props, furniture }) => {
        const solids = [...props, ...furniture.filter(({ passable }) => !passable)]
        return [layout.floor, buildWorld(layout, solids.map(({ rect }) => rect))]
    })
)
const dataOf = (id: FloorId) => FLOOR_DATA.find(({ layout }) => layout.floor === id)!
const labelsOf = (id: FloorId) => buildModel(dataOf(id).layout, WORLDS.get(id)!).labels
const START = WORLDS.get("1f")!.start
const GUIDE = "行きたい場所や物をタップ（矢印キーでも歩けます）"
const LOADING = "山荘の扉を開けています…"
const OPEN_KEYS = ["Enter", "Space", "KeyE"]
const WALK_TIMEOUT = 60_000
const COVER_MS = 250 // 覆うのも薄れるのも同じ長さ
const MOVES: Record<FloorId, string[]> = {
    b1: ["上の階へ（1F プロフィール）"],
    "1f": ["上の階へ（2F 経歴・技術）", "下の階へ（B1 自己学習）"],
    "2f": ["上の階へ（3F 作品・考え）", "下の階へ（1F プロフィール）"],
    "3f": ["上の階へ（屋上 リンク）", "下の階へ（2F 経歴・技術）"],
    rf: ["下の階へ（3F 作品・考え）"],
}

const [show, pick, dispose] = [vi.fn<WalkScene["show"]>(), vi.fn<WalkScene["pick"]>(), vi.fn()]
const createScene = vi.fn<(host: HTMLElement, options: SceneOptions) => WalkScene>()
const load = vi.fn<() => Promise<void>>()
const [onGuide, onFail, onFloor] = [vi.fn(), vi.fn(), vi.fn<(floor: FloorId) => void>()]
const frames = new Map<number, FrameRequestCallback>()
let container: HTMLElement
let root: Root
let now: number

type Options = Partial<ComponentProps<typeof WalkScreenType>>
const settle = () => act(async () => vi.dynamicImportSettled())
const render = async (options: Options = {}) => {
    const { WalkScreen } = await import("../WalkScreen")
    await act(async () => root.render(<WalkScreen floors={FLOOR_DATA} onGuide={onGuide} onFail={onFail} onFloor={onFloor} {...options} />))
}
const mount = async (options?: Options) => {
    await render(options)
    await settle()
}
const leave = () => act(async () => root.unmount())
const comeBack = async (options?: Options) => {
    await leave()
    root = createRoot(container)
    show.mockClear()
    await mount(options)
}

const stage = () => createScene.mock.lastCall![0]
const drawn = () => createScene.mock.lastCall![1]
const shown = () => show.mock.lastCall?.[0]
const position = (): Point => shown()?.position ?? drawn().start.position
const controls = () => Array.from(container.querySelectorAll<HTMLElement>("button, a"))
const control = (name: string) => controls().find(({ textContent }) => textContent === name)
const view = () => controls().find(({ textContent }) => textContent?.startsWith("視点"))!
const examine = () => controls().find(({ textContent }) => textContent?.startsWith("調べる"))
const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]')
const heading = () => dialog()?.querySelector<HTMLElement>("h2, h3") ?? null
const click = (target: HTMLElement) => act(async () => target.click())
const run = (count: number) =>
    act(async () => {
        for (let left = count; left > 0; left--) {
            now += 1000 / 60
            const due = [...frames.values()]
            frames.clear()
            due.forEach((callback) => callback(now))
        }
    })
const key = (type: "keydown" | "keyup", code: string, init: KeyboardEventInit = {}, target: Element = stage()) =>
    act(async () => void target.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true, ...init })))
// jsdom には PointerEvent が無い
const press = (target: Element) =>
    act(async () => {
        for (const type of ["pointerdown", "pointerup"]) {
            const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY: 50 })
            target.dispatchEvent(Object.assign(event, { pointerId: 1, isPrimary: true, pointerType: "touch" }))
        }
    })
const tap = async (point: Point) => {
    pick.mockReturnValue(point)
    await press(stage())
}
const moves = () => controls().filter(({ textContent }) => /^[上下]の階へ/.test(textContent!))
const stairsOf = (id: FloorId) => dataOf(id).props.find(({ kind }) => kind === "stairs")!
const openProp = async ({ rect }: Prop) => {
    await tap({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 })
    for (let i = 0; i < 30 && !dialog(); i++) await run(60)
}
const openStairs = () => openProp(stairsOf("1f")) // どの階も同じ場所にある
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))
// jsdom は focus のたびに 0ms の timer を積むので、流してから画面の timer を数える
const timersLeft = async () => (await wait(0), vi.getTimerCount())
// 移る先の名前のボタンを押す。描いた記録は、移った先のものだけにする
const leaveFor = async (id: FloorId) => {
    const { label, navName } = findFloor(id)
    await click(moves().find(({ textContent }) => textContent!.includes(`（${label} ${navName}）`))!)
    show.mockClear()
}
const climb = async (id: FloorId) => {
    await openStairs()
    await leaveFor(id)
    for (let i = 0; i < 2; i++) await wait(COVER_MS)
}
// 廊下を左へ歩く
const walkLeft = async (count: number) => {
    stage().focus()
    for (const code of ["ArrowUp", "ArrowLeft"]) await key("keydown", code)
    await run(count)
    for (const code of ["ArrowUp", "ArrowLeft"]) await key("keyup", code)
}

beforeEach(() => {
    vi.resetAllMocks()
    createScene.mockImplementation(() => ({ show, pick, dispose }))
    load.mockResolvedValue()
    frames.clear()
    sessionStorage.clear()
    now = 1000
    let id = 0
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => (frames.set(++id, callback), id))
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => void frames.delete(handle))
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: false }))
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    // 読み込みは 1 度しか起きないので、テストごとにモジュールを読み直す
    vi.resetModules()
    vi.doMock("../scene", async () => {
        await load()
        return { WALK_VIEW_LENGTH: 350, createScene }
    })
    container = document.body.appendChild(document.createElement("div"))
    root = createRoot(container)
})

afterEach(async () => {
    await leave()
    container.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe("buttons over the stage", () => {
    it("always shows the three, tells the guidebook and links to the contact page", async () => {
        await mount()
        const always = () => controls().filter((item) => item !== examine() && !dialog()?.contains(item))
        const names = ["視点: 斜め上から", "攻略本", "連絡する"]
        expect(always().map(({ textContent }) => textContent)).toEqual(names)
        const contact = control("連絡する")!
        expect([contact.getAttribute("href"), contact.dataset.primary]).toEqual([CONTACT_DOOR.href, "true"])

        await click(examine()!)
        expect(dialog()).not.toBeNull()
        expect(always().map(({ textContent }) => textContent)).toEqual(names)
        expect(onGuide).not.toHaveBeenCalled()
        await click(control("攻略本")!)
        expect(onGuide).toHaveBeenCalledTimes(1)
    })

    it("shows the name of the view from md, and only reads it out below", async () => {
        await mount()
        const [name, ...others] = view().querySelectorAll(".sr-only")
        expect([name.textContent, others]).toEqual([expect.stringMatching(/^[^視]*斜め上から$/), []])
        expect(name.classList).toContain("md:not-sr-only")
    })

    it("does not walk by a press on a button, and lets a press between them through to the stage", async () => {
        await mount()
        const layer = (from: Element) => from.closest(".pointer-events-auto, .pointer-events-none")!
        for (const item of controls()) {
            expect(stage().contains(item), item.textContent!).toBe(false)
            expect(layer(item).classList, item.textContent!).toContain("pointer-events-auto")
            expect(layer(layer(item).parentElement!).classList, item.textContent!).toContain("pointer-events-none")
            await press(item)
        }
        await run(60)
        expect([pick.mock.calls.length, position()]).toEqual([0, START.position])
    })
})

describe("the view button", () => {
    it("gives the focus back to the stage, so that the keys walk on, but not while a window is open", async () => {
        await mount()
        view().focus()
        await click(view())
        expect(document.activeElement).toBe(stage())
        await click(examine()!)
        view().focus()
        await click(view())
        expect([document.activeElement, dialog() !== null]).toEqual([view(), true])
    })
})

describe("examining", () => {
    it("offers the prop in reach from the start, follows it on the way, and opens nothing when there is none", async () => {
        await mount()
        const live = container.querySelector('[aria-live="polite"]')!
        const seen: (string | undefined)[] = []
        for (let i = 0; i < 15; i++) {
            const name = propInReach(WORLDS.get("1f")!, dataOf("1f").props, position())?.name
            expect(examine()?.textContent).toBe(name && `調べる（${name}）`)
            expect(live.textContent).toContain(name ?? "")
            if (!name) for (const code of OPEN_KEYS) await key("keydown", code)
            expect(dialog()).toBeNull()
            seen.push(name)
            await walkLeft(10)
        }
        expect(seen).toEqual(expect.arrayContaining(["階段", undefined, "案内人の PC"]))
    })

    it.each(OPEN_KEYS)("opens the window by %s on the stage, but not with a modifier or by a repeat", async (code) => {
        await mount()
        for (const init of [{ shiftKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }, { repeat: true }]) {
            await key("keydown", code, init)
            expect(dialog(), JSON.stringify(init)).toBeNull()
        }
        await key("keydown", code)
        expect(heading()?.textContent).toBe("階段")
    })
})

describe("window", () => {
    it("has papers of the same URL to show", () => {
        const { props } = dataOf("1f")
        const shared = props.filter(({ papers }) => new Set(papers.map(({ href }) => href)).size < papers.length)
        expect(shared.length).toBeGreaterThan(0)
    })

    it.each(FLOORS.map(({ id }) => id))("shows every prop of %s with all its papers after a tap on it", async (id) => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        const text = (value: string | null) => value!.replace(/\s/g, "")
        const markOf = (href: string) => (isExternalHref(href) ? "↗" : "")
        await mount({ floor: id })
        for (const { kind, name, description, papers, link, rect } of dataOf(id).props) {
            await tap({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 })
            for (let i = 0; i < 30 && !dialog(); i++) await run(60)
            expect(heading()?.textContent).toBe(name)
            expect(control("外に出る"), name).toBeUndefined()
            expect(moves().map(({ textContent }) => textContent), name).toEqual(kind === "stairs" ? MOVES[id] : [])
            expect([...moves(), control("とじる")!].map(({ dataset }) => dataset.primary), name).toEqual([...moves().map(() => "true"), undefined])
            const labelledBy = dialog()!.getAttribute("aria-labelledby")!
            expect(document.getElementById(labelledBy)).toBe(heading())
            const content = text(dialog()!.textContent)
            expect(content).toContain(text(description))

            const expected = [...papers.map(({ title, href }) => ({ title, href })), ...(link ? [{ title: link.label, href: link.href }] : [])]
            const links = Array.from(dialog()!.querySelectorAll("a"))
            expect(links.map((a) => [text(a.textContent), a.getAttribute("href")]), name).toEqual(
                expected.map(({ title, href }) => [text(title) + markOf(href), href])
            )
            for (const { title, line, href } of papers) expect(content).toContain(text(title) + markOf(href) + text(line))
            for (const a of links) {
                const attributes = isExternalHref(a.getAttribute("href")!) ? ["_blank", "noopener noreferrer"] : [null, null]
                expect([a.getAttribute("target"), a.getAttribute("rel")]).toEqual(attributes)
            }
            await click(control("とじる")!)
            expect(dialog()).toBeNull()
        }
        expect(error).not.toHaveBeenCalled()
    }, WALK_TIMEOUT)

    it("moves the focus to its heading, and back to the stage when it is closed by the button or by Escape anywhere", async () => {
        await mount()
        const escapeOn = (find: () => HTMLElement) => async () => {
            find().focus()
            await key("keydown", "Escape", {}, find())
        }
        const targets = [() => heading()!, () => control("とじる")!, view, () => control("攻略本")!, () => control("連絡する")!, stage]
        for (const close of [() => click(control("とじる")!), ...targets.map(escapeOn)]) {
            await click(examine()!)
            expect(document.activeElement).toBe(heading())
            expect([dialog()!.getAttribute("aria-modal"), container.querySelector("[inert]")]).toEqual([null, null])
            await close()
            expect([dialog(), document.activeElement]).toEqual([null, stage()])
        }
    })

    it("neither closes nor opens again while Enter is held", async () => {
        await mount()
        stage().focus()
        await key("keydown", "Enter")
        await key("keydown", "Enter", { repeat: true }, document.activeElement!)
        expect(document.activeElement).toBe(heading())
        await click(control("とじる")!)
        await key("keydown", "Enter", { repeat: true }, document.activeElement!)
        expect(dialog()).toBeNull()
        await key("keydown", "Enter", {}, document.activeElement!)
        expect(dialog()).not.toBeNull()
    })

    it("stops the walk while it is open, still changes the view, and walks again after it", async () => {
        await mount()
        stage().focus()
        await key("keydown", "ArrowUp")
        await run(5)
        await key("keydown", "Enter")
        expect(dialog()).not.toBeNull()
        const at = position()
        expect(at).not.toEqual(START.position)
        await tap({ x: 400, y: 260 })
        await key("keydown", "ArrowLeft")
        await run(300)
        expect([position(), frames.size]).toEqual([at, 0])
        await click(view())
        await run(60)
        expect([view().textContent, shown()!.eye, frames.size]).toEqual(["視点: 一人称", { height: 50, pitch: 0 }, 0])

        await click(control("とじる")!)
        await run(60)
        expect(position()).toEqual(at)
        await key("keydown", "KeyS")
        await run(5)
        expect(position()).not.toEqual(at)
    })
})

describe("going out", () => {
    const entrance = dataOf("1f").props.find(({ kind }) => kind === "entrance")!

    it("offers it before the closing button only in the window of the entrance", async () => {
        await mount({ onLeave: vi.fn() })
        for (const prop of dataOf("1f").props) {
            await openProp(prop)
            expect(heading()?.textContent).toBe(prop.name)
            const buttons = Array.from(dialog()!.querySelectorAll("button"), ({ textContent, dataset }) => [textContent, dataset.primary])
            const before = prop === entrance ? [["外に出る", "true"]] : prop.kind === "stairs" ? MOVES["1f"].map((text) => [text, "true"]) : []
            expect(buttons, prop.name).toEqual([...before, ["とじる", undefined]])
            await click(control("とじる")!)
        }
    }, WALK_TIMEOUT)

    it.each([
        ["when it is taken away", () => {}],
        ["when the page is hidden before that", () => window.dispatchEvent(new Event("pagehide"))],
    ])("goes on from the start of 1F with the view of now, not from the door, %s", async (_, before) => {
        const onLeave = vi.fn()
        await mount({ onLeave })
        await openProp(entrance)
        expect(position()).not.toEqual(START.position)
        await click(view())
        await click(control("外に出る")!)
        expect(onLeave).toHaveBeenCalledTimes(1)
        await act(async () => void before())
        await leave()
        expect(readWalkSave(WORLDS)).toEqual({ floor: "1f", ...START, view: "inside" })
        expect([dispose.mock.calls.length, frames.size, onGuide.mock.calls.length, onFail.mock.calls.length]).toEqual([1, 0, 0, 0])
    })
})

describe("new floors", () => {
    it("closes the window of the old ones", async () => {
        await mount()
        await click(examine()!)
        await mount({ floors: [...FLOOR_DATA] })
        expect([dialog(), examine()?.textContent, createScene.mock.calls.length]).toEqual([null, "調べる（階段）", 2])
    })
})

describe("how to walk", () => {
    it("shows a line until the first walk, not until a turn", async () => {
        await mount()
        expect(container.textContent).toContain(GUIDE)
        await click(view())
        await key("keydown", "ArrowLeft")
        await run(10)
        await key("keyup", "ArrowLeft")
        expect(shown()!.facing).not.toEqual(START.facing)
        expect(container.textContent).toContain(GUIDE)
        await key("keydown", "KeyW")
        await run(10)
        await key("keyup", "KeyW")
        await run(60)
        expect(container.textContent).not.toContain(GUIDE)
    })

    it("tells the keys of the view of now on the stage", async () => {
        await mount()
        const label = () => stage().getAttribute("aria-label")
        const above = label()
        expect(above).toMatch(/矢印キー.*Enter.*スペース.*E/)
        await click(view())
        expect(label()).toMatch(/ドラッグ.*Enter.*スペース.*E/)
        await click(view())
        expect(label()).toBe(above)
    })
})

describe("going on", () => {
    it("starts again from the place, the facing and the view where it was left", async () => {
        await mount()
        await click(view())
        await key("keydown", "KeyW")
        await key("keydown", "ArrowLeft")
        await run(20)
        const { position: at, facing } = shown()!
        expect(at).not.toEqual(START.position)
        await comeBack()
        expect(drawn()).toMatchObject({ start: { position: at, facing }, center: at })
        await run(1)
        expect([view().textContent, shown()?.eye]).toEqual(["視点: 一人称", { height: 50, pitch: 0 }])
        expect(container.textContent).not.toContain(GUIDE)
    })

    it.each<[string, FloorId | undefined, boolean]>([
        ["no floor", undefined, true],
        ["the same floor", "2f", true],
        ["another floor", "1f", false],
    ])("with %s given, goes on from 2F: %s", async (_, floor, goesOn) => {
        await mount({ floor: "2f" })
        expect(drawn().model.labels).toEqual(labelsOf("2f"))
        await walkLeft(20)
        const at = position()
        await comeBack({ floor })
        expect(drawn().model.labels).toEqual(labelsOf(goesOn ? "2f" : "1f"))
        expect(drawn().start.position).toEqual(goesOn ? at : START.position)
    })

    it("offers the prop in reach of the place where it goes on, before any walk", async () => {
        await mount()
        await walkLeft(60)
        expect(examine()?.textContent).toBe("調べる（案内人の PC）")
        await comeBack()
        expect(examine()?.textContent).toBe("調べる（案内人の PC）")
        await key("keydown", "KeyE")
        expect(heading()?.textContent).toBe("案内人の PC")
        expect(show).not.toHaveBeenCalled()
    })

    it("keeps the place also when the page is hidden for good", async () => {
        await mount()
        await walkLeft(20)
        await act(async () => void window.dispatchEvent(new Event("pagehide")))
        const { position: at, facing } = shown()!
        expect(readWalkSave(WORLDS)).toEqual({ floor: "1f", position: at, facing, view: "above" })
    })

    it("starts from the start of 1F when what was kept is broken", async () => {
        await mount({ floor: "2f" })
        await walkLeft(20)
        await leave()
        for (const name of Object.keys(sessionStorage)) sessionStorage.setItem(name, "{")
        root = createRoot(container)
        await mount()
        expect(drawn().model.labels).toEqual(labelsOf("1f"))
        expect(drawn().start).toEqual(START)
        expect(container.textContent).toContain(GUIDE)
    })

    it("walks and leaves without an error when sessionStorage is blocked", async () => {
        vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
            throw new Error("blocked")
        })
        await mount()
        await walkLeft(20)
        expect(position()).not.toEqual(START.position)
        await comeBack()
        expect(drawn().start).toEqual(START)
        expect(onFail).not.toHaveBeenCalled()
    })
})

describe("loading", () => {
    const wait = () => {
        const ends = { finish: () => {}, fail: (_: Error) => {} }
        load.mockReturnValue(new Promise<void>((resolve, reject) => Object.assign(ends, { finish: resolve, fail: reject })))
        return ends
    }

    it("shows a word until the stage is ready, and cleans up once when it leaves", async () => {
        const { finish } = wait()
        await render()
        await vi.waitFor(() => expect(load).toHaveBeenCalled())
        expect(container.textContent).toContain(LOADING)
        finish()
        await settle()
        expect(container.textContent).not.toContain(LOADING)
        expect([createScene.mock.calls.length, dispose.mock.calls.length]).toEqual([1, 0])
        await leave()
        expect([dispose.mock.calls.length, frames.size, onFail.mock.calls.length]).toEqual([1, 0, 0])
    })

    it("keeps what was kept when it leaves before the stage is ready", async () => {
        await mount()
        await walkLeft(20)
        const at = position()
        const { finish } = wait()
        vi.resetModules()
        await leave()
        root = createRoot(container)
        await render()
        await leave()
        finish()
        await settle()
        expect(readWalkSave(WORLDS)?.position).toEqual(at)
    })

    it.each([
        ["loading", () => load.mockRejectedValue(new Error("offline"))],
        ["WebGL", () => createScene.mockImplementation(() => { throw new Error("no WebGL") })],
    ])("tells once that it could not start when %s fails", async (_, fail) => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        fail()
        await mount()
        expect(onFail).toHaveBeenCalledTimes(1)
        expect(container.textContent).not.toContain(LOADING)
        await mount({ onGuide: vi.fn() })
        await leave()
        expect(onFail).toHaveBeenCalledTimes(1)
    })

    it.each<[string, (ends: ReturnType<typeof wait>) => void]>([
        ["ends", ({ finish }) => finish()],
        ["fails", ({ fail }) => fail(new Error("offline"))],
    ])("makes and tells nothing when it is left before the loading %s", async (_, end) => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        const ends = wait()
        await render()
        await vi.waitFor(() => expect(load).toHaveBeenCalled())
        await leave()
        end(ends)
        await settle()
        expect([createScene.mock.calls.length, onFail.mock.calls.length]).toEqual([0, 0])
    })
})

describe("stairs", () => {
    const mountTimed = async (options?: Options) => {
        await mount(options)
        // 読み込みと React の仕事は止めず、画面の時計だけを進める
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    }
    const reduceMotion = () =>
        vi.stubGlobal("matchMedia", (query: string) => Object.assign(new EventTarget(), { matches: query.includes("reduce") }))
    const cover = () => Array.from(container.querySelectorAll<HTMLElement>("div")).find(({ style }) => style.opacity !== "")
    const isCovered = () => cover()?.style.opacity === "1"
    const scenes = () => [createScene.mock.calls.length, dispose.mock.calls.length]
    const lives = () => Array.from(container.querySelectorAll('[role="status"], [aria-live]'))
    const told = () => lives().map(({ textContent }) => textContent).filter((text) => text!.includes("着きました"))
    const tryToWalk = async (code: string) => {
        await key("keydown", code)
        await run(10)
        await key("keyup", code)
    }

    it.each([
        ["above", "視点: 斜め上から", "ArrowDown"],
        ["inside", "視点: 一人称", "KeyW"],
    ])("goes up from B1 to the roof and down again seen from %s, ready to walk at the stairs", async (_, name, forward) => {
        await mountTimed({ floor: "b1" })
        if (view().textContent !== name) await click(view())
        for (const id of ["1f", "2f", "3f", "rf", "3f", "2f", "1f", "b1"] as const) {
            await climb(id)
            const { stand } = stairsOf(id)
            expect(drawn().model.labels, id).toEqual(labelsOf(id))
            expect(drawn(), id).toMatchObject({ start: { position: stand, facing: { x: -1, y: 0 } }, center: stand })
            expect([dialog(), document.activeElement, view().textContent], id).toEqual([null, stage(), name])
            expect([isBlocked(WORLDS.get(id)!, stand), propInReach(WORLDS.get(id)!, dataOf(id).props, stand)?.kind], id).toEqual([false, "stairs"])
            expect(examine()?.textContent, id).toBe("調べる（階段）")

            await tryToWalk(forward)
            const byKey = position()
            expect(byKey, id).not.toEqual(stand)
            expect(shown()!.eye !== null, id).toBe(name === "視点: 一人称")
            await tap({ x: 600, y: 260 })
            await run(30)
            expect(position().x, id).toBeLessThan(byKey.x)
        }
        expect(onFail).not.toHaveBeenCalled()
    }, WALK_TIMEOUT)

    it("changes the floor under a cover, one floor for two presses, and lets nobody walk until the cover is gone", async () => {
        await mountTimed()
        await openStairs()
        const at = position()
        const [up] = moves()
        await act(async () => [up, up].forEach((button) => button.click()))
        const expectStill = async (place: Point) => {
            stage().focus()
            await tryToWalk("ArrowDown")
            await tap({ x: 600, y: 260 })
            await run(30)
            for (const code of OPEN_KEYS) await key("keydown", code)
            expect([position(), dialog(), examine()]).toEqual([place, null, undefined])
            expect(container.textContent).not.toContain(LOADING)
        }

        expect([isCovered(), scenes()]).toEqual([true, [1, 0]])
        await expectStill(at)
        await wait(COVER_MS - 1)
        expect([isCovered(), scenes()]).toEqual([true, [1, 0]])
        show.mockClear()
        await wait(1)
        expect([isCovered(), scenes()]).toEqual([false, [2, 1]])
        expect(drawn().model.labels).toEqual(labelsOf("2f"))
        await expectStill(stairsOf("2f").stand)
        await wait(COVER_MS - 1)
        await expectStill(stairsOf("2f").stand)
        await wait(1)
        await tryToWalk("ArrowDown")
        expect(position()).not.toEqual(stairsOf("2f").stand)
        await wait(COVER_MS * 4)
        expect([scenes(), vi.getTimerCount()]).toEqual([[2, 1], 0])
    })

    it("lays the cover over the stage and under the buttons, which still work and keep the view for the new floor", async () => {
        await mountTimed()
        await openStairs()
        await leaveFor("2f")
        expect(cover()!.classList).toContain("pointer-events-none")
        const isBefore = (one: Element, other: Element) => Boolean(one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING)
        expect(isBefore(stage(), cover()!)).toBe(true)
        for (const button of [view(), control("攻略本")!, control("連絡する")!]) expect(isBefore(cover()!, button)).toBe(true)
        const probe = document.createElement("div")
        probe.style.transition = STAIRS_COVER_TRANSITION
        const coverStyle = () => [cover()!.style.opacity, cover()!.style.transition]
        expect(coverStyle(), "covering").toEqual(["1", probe.style.transition])

        await click(control("攻略本")!)
        expect(onGuide).toHaveBeenCalledTimes(1)
        await click(view())
        await wait(COVER_MS)
        expect(coverStyle(), "uncovering").toEqual(["0", probe.style.transition])
        await run(1)
        expect([view().textContent, shown()?.eye]).toEqual(["視点: 一人称", { height: 50, pitch: 0 }])
        await click(view())
        await run(1)
        expect([view().textContent, shown()?.eye, scenes()]).toEqual(["視点: 斜め上から", null, [2, 1]])
    })

    it("changes the floor at once without a cover for reduced motion", async () => {
        reduceMotion()
        await mountTimed()
        await openStairs()
        await leaveFor("2f")
        expect([isCovered(), scenes(), await timersLeft()]).toEqual([false, [2, 1], 0])
        expect(drawn().model.labels).toEqual(labelsOf("2f"))
        await tryToWalk("ArrowDown")
        expect(position()).not.toEqual(stairsOf("2f").stand)
    })

    it.each([
        ["covers", 0, 1],
        ["fades", COVER_MS, 2],
    ])("leaves no timer and no game behind when it is left while the cover %s", async (_, before, made) => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        await mountTimed()
        await openStairs()
        await leaveFor("2f")
        await wait(before)
        await wait(COVER_MS / 2)
        await leave()
        expect([scenes(), await timersLeft(), frames.size]).toEqual([[made, made], 0, 0])
        await wait(COVER_MS * 4)
        expect([scenes(), error.mock.calls, onFail.mock.calls]).toEqual([[made, made], [], []])
    })

    it("goes on from the new floor, the place, the facing and the view where it was left, and tells that floor", async () => {
        await mountTimed()
        await climb("2f")
        await click(view())
        await key("keydown", "ArrowLeft")
        await tryToWalk("KeyW")
        await key("keyup", "ArrowLeft")
        const { position: at, facing } = shown()!
        expect(at).not.toEqual(stairsOf("2f").stand)
        onFloor.mockClear()
        await comeBack()
        expect(drawn().model.labels).toEqual(labelsOf("2f"))
        expect(drawn().start).toMatchObject({ position: at, facing })
        expect(view().textContent).toBe("視点: 一人称")
        expect([onFloor.mock.calls, told()]).toEqual([[["2f"]], []])
    })

    it("reads out the floor it came to, not the one it starts on, and does not show how to walk again", async () => {
        await mountTimed()
        expect(told()).toEqual([])
        expect(container.textContent).toContain(GUIDE)
        const before = lives()
        await click(examine()!) // 1 歩も歩かずに移る
        await leaveFor("2f")
        for (let i = 0; i < 2; i++) await wait(COVER_MS)
        expect(told()).toEqual(["2F 経歴・技術に着きました"])
        // 文と一緒に現れた要素は、読み上げられないことがある
        expect(before).toContain(lives().find(({ textContent }) => textContent === told()[0]))
        expect(container.textContent).not.toContain(GUIDE)
        await climb("1f")
        expect(told()).toEqual(["1F プロフィールに着きました"])
    })

    it("tells the floor at the start and after a move to a parent that draws again, without making the game again", async () => {
        const { WalkScreen } = await import("../WalkScreen")
        const Parent = () => {
            const [at, setAt] = useState<FloorId>()
            const tell = (id: FloorId) => {
                onFloor(id)
                setAt(id)
            }
            return (
                <>
                    <output>{at}</output>
                    <WalkScreen floors={FLOOR_DATA} onGuide={() => {}} onFail={() => {}} onFloor={tell} />
                </>
            )
        }
        await act(async () => root.render(<Parent />))
        await settle()
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
        const at = () => container.querySelector("output")!.textContent
        expect([at(), scenes()]).toEqual(["1f", [1, 0]])
        await climb("2f")
        expect([at(), scenes(), onFloor.mock.calls]).toEqual(["2f", [2, 1], [["1f"], ["2f"]]])
    })

    it.each([
        ["under the cover", () => {}],
        ["with reduced motion", reduceMotion],
    ])("tells once that the new floor could not be made %s, and does not try again", async (_, prepare) => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        prepare()
        await mountTimed()
        await openStairs()
        const at = position()
        createScene.mockImplementation(() => { throw new Error("no WebGL") })
        await leaveFor("2f")
        for (let i = 0; i < 4; i++) await wait(COVER_MS)
        expect([examine(), dialog(), await timersLeft()]).toEqual([undefined, null, 0])
        await leave()
        expect([onFail.mock.calls.length, scenes(), onFloor.mock.calls]).toEqual([1, [2, 1], [["1f"]]])
        expect(readWalkSave(WORLDS)).toMatchObject({ floor: "1f", position: at })
    })

    it.each([
        ["covers", 0],
        ["fades", 1],
    ])("stays on the floor it is on, without the cover, when new floors come while the cover %s", async (_, before) => {
        await mountTimed({ floor: "1f" })
        await openStairs()
        await leaveFor("2f")
        for (let i = 0; i < before; i++) await wait(COVER_MS)
        const id = before ? "2f" : "1f"
        await mount({ floor: "1f", floors: [...FLOOR_DATA] })
        expect([isCovered(), told(), onFloor.mock.lastCall]).toEqual([false, [], [id]])
        expect(drawn().model.labels).toEqual(labelsOf(id))
        const at = position()
        await tryToWalk("ArrowDown")
        expect(position()).not.toEqual(at)
    })

    it("keeps the page from scrolling by the keys to walk while the cover is there", async () => {
        await mountTimed()
        await openStairs()
        await leaveFor("2f")
        const isTaken = async (code: string, init: KeyboardEventInit = {}) => {
            const event = new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true, ...init })
            await act(async () => void stage().dispatchEvent(event))
            return event.defaultPrevented
        }
        for (const code of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]) expect(await isTaken(code), code).toBe(true)
        expect([await isTaken("Tab"), await isTaken("ArrowLeft", { altKey: true })]).toEqual([false, false])
    })
})
