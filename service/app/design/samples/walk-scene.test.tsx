// @vitest-environment jsdom
import { act, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { SceneOptions, WalkScene } from "@/components/walk/scene"
import { FLOORS, findFloor } from "@/lib/building/floors"
import { layoutFloor, projectTopDown } from "@/lib/building/layout"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildProps } from "@/lib/walk/props"
import { itemBoxes } from "@/lib/walk/shapes"

/**
 * /design の WalkScene の見本の contract tests. Reference: order.md AC-7, Issue #411 / AC-8, Issue #412 / AC-11, Issue #413 / AC-11, Issue #414 / AC-10, Issue #415
 * 描画（components/walk/scene）は丸ごと偽物にし、見本が渡す引数・片付け・失敗の扱いを確かめる。
 */

vi.mock("next/link", () => ({
    default: ({ children, ...props }: ComponentProps<"a">) => <a {...props}>{children}</a>,
}))

const dispose = vi.fn()
const show = vi.fn<WalkScene["show"]>()
const pick = vi.fn<WalkScene["pick"]>()
const createScene = vi.fn((_host: HTMLElement, _options: SceneOptions): WalkScene => ({ dispose, show, pick }))
const frames = new Map<number, FrameRequestCallback>()
const load = vi.fn(async () => {})

let container: HTMLElement
let root: Root

beforeEach(async () => {
    vi.resetAllMocks()
    createScene.mockImplementation(() => ({ dispose, show, pick }))
    frames.clear()
    sessionStorage.clear()
    let id = 0
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => (frames.set(++id, callback), id))
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => void frames.delete(handle))
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: false }))
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    // 読み込みは 1 度しか起きないので、テストごとにモジュールを読み直す
    vi.resetModules()
    vi.doMock("@/components/walk/scene", async () => {
        await load()
        return { WALK_VIEW_LENGTH: 350, createScene }
    })
    const { DESIGN_SAMPLES } = await import("./index")
    const { Sample } = DESIGN_SAMPLES.find(({ id }) => id === "walk-scene")!
    container = document.body.appendChild(document.createElement("div"))
    root = createRoot(container)
    await act(async () => root.render(<Sample theme="light" />))
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

const buttons = () => Array.from(container.querySelectorAll("button"))
const settle = () => act(async () => vi.dynamicImportSettled())
const press = async (button: HTMLButtonElement) => {
    await act(async () => button.click())
    await settle()
}
const toggle = () => press(buttons()[0])
const choose = (name: string) => press(buttons().find(({ textContent }) => textContent === name)!)
const map = () => container.querySelector("[data-floor]")
const message = () => container.querySelector('[role="status"]')?.textContent ?? ""
const drawn = () => createScene.mock.lastCall![1]

describe("WalkScene sample", () => {
    it("shows only a button, draws when it is pressed and cleans up when it is pressed again", async () => {
        expect(buttons()).toHaveLength(1)
        expect([container.textContent, map()]).toEqual([buttons()[0].textContent, null])
        expect(load).not.toHaveBeenCalled()

        await toggle()
        expect(createScene).toHaveBeenCalledTimes(1)
        expect(container.contains(createScene.mock.lastCall![0])).toBe(true)
        expect([map() !== null, message()]).toEqual([true, ""])
        expect(dispose).not.toHaveBeenCalled()

        await toggle()
        expect(dispose).toHaveBeenCalledTimes(1)
        expect([buttons().length, map()]).toEqual([1, null])
    })

    it.each([
        ["b1", 10, Infinity],
        ["1f", 2, 2],
        ["2f", 10, Infinity],
        ["3f", 1, 1],
        ["rf", 3, 3],
    ])("draws %s beside the map of the same layout, leaving no other scene", async (id, min, max) => {
        await toggle()
        await choose(FLOORS.find((floor) => floor.id === id)!.label)
        expect(createScene.mock.calls.length - dispose.mock.calls.length).toBe(1)

        const names = drawn().model.labels.map(({ text }) => text)
        expect(names.length).toBeGreaterThanOrEqual(min)
        expect(names.length).toBeLessThanOrEqual(max)
        expect(map()!.getAttribute("data-floor")).toBe(id)
        const labels = Array.from(map()!.querySelectorAll('[data-part="label"]'))
        expect(labels.map(({ textContent }) => textContent)).toEqual(names)
    })

    const FRAMES = FLOORS.flatMap(({ label }) => [
        { label, w: 695, h: 400 },
        { label, w: 340, h: 400 },
    ])
    it.each(FRAMES)("switches $label in a $w x $h frame between the whole building and the walking distance", async ({ label, w, h }) => {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(w)
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(h)
        await toggle()
        await choose(label)
        await choose("全体")
        const { model, center, viewLength } = drawn()
        const origin = projectTopDown(center)
        const corners = model.boxes.flatMap(({ rect, bottom, height }) =>
            [rect.x, rect.x + rect.w].flatMap((x) =>
                [rect.y, rect.y + rect.h].flatMap((y) => {
                    const flat = projectTopDown({ x, y })
                    // 高さは cos30° に縮んで上へ写る
                    return [bottom, bottom + height].map((up) => ({
                        across: Math.abs(flat.x - origin.x),
                        down: Math.abs(flat.y - origin.y - up * Math.cos(Math.PI / 6)),
                    }))
                })
            )
        )
        const unit = viewLength / Math.min(w, h)
        expect(Math.max(...corners.map(({ across }) => across))).toBeLessThanOrEqual((w * unit) / 2)
        expect(Math.max(...corners.map(({ down }) => down))).toBeLessThanOrEqual((h * unit) / 2)

        await choose("歩くときの近さ")
        await choose(label) // 続きが無ければ 1F から始まる
        expect(drawn()).toMatchObject({ viewLength: 350, center: drawn().start.position })
        expect(createScene.mock.calls.length - dispose.mock.calls.length).toBe(1)
    })

    it.each(FLOORS)("shows the props and the furniture of $id, and the labels of the props only at the walking distance", async ({ id, label }) => {
        await toggle()
        await choose(label)
        await choose("全体")
        const whole = drawn().model
        await choose("歩くときの近さ")
        await choose(label)
        const near = drawn().model

        expect(whole.propLabels).toEqual([])
        // 部屋ごとに 1 つと階段。1F は机・本棚・額・受付・案内人の PC・入口の扉と階段
        expect(near.propLabels).toHaveLength(id === "1f" ? 7 : near.labels.length + 1)
        expect(near.propLabels.map(({ text }) => text)).toContain("階段")
        expect(near.insidePropLabels).toHaveLength(near.propLabels.length)
        expect(near.labels).toEqual(whole.labels)
        // 敷物の色は家具だけが使う
        expect(whole.boxes.filter(({ color }) => color === "--ds-map-rug")).not.toEqual([])
        expect(near.boxes).toEqual(whole.boxes)
    })

    it("furnishes 1F, with a desk, a bookshelf and frames in the profile room", async () => {
        // 1F の部屋と物の場所は、紙が無くても変わらない
        const layout = layoutFloor(findFloor("1f"), [])
        const props = buildProps(layout, [])
        const profile = props.filter(({ kind }) => ["desk", "bookshelf", "frame"].includes(kind))
        expect(profile).toHaveLength(3)
        await toggle()
        const { boxes } = drawn().model
        for (const prop of profile) expect(boxes, prop.kind).toEqual(expect.arrayContaining(itemBoxes([prop], [])))
        expect(boxes).toEqual(expect.arrayContaining(itemBoxes(props, buildFurniture(layout, props))))
    })

    it("does not draw when it is closed while loading", async () => {
        let finish = () => {}
        load.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
        await act(async () => buttons()[0].click())
        await vi.waitFor(() => expect(load).toHaveBeenCalled())
        await act(async () => buttons()[0].click())
        finish()
        await settle()
        expect(createScene).not.toHaveBeenCalled()
        expect(buttons()).toHaveLength(1)
    })

    it.each([
        ["loading", () => load.mockRejectedValue(new Error("offline"))],
        ["WebGL", () => createScene.mockImplementation(() => { throw new Error("no WebGL") })],
    ])("shows a short message and keeps the page when %s fails", async (_, fail) => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        fail()
        await toggle()
        expect(message()).not.toBe("")
        expect(map()).not.toBeNull()

        await toggle()
        expect([buttons().length, message()]).toEqual([1, ""])
    })
})

describe("walking in the sample", () => {
    const stage = () => createScene.mock.lastCall![0]
    const live = () => container.querySelector('[aria-live="polite"]')
    const statuses = () => Array.from(container.querySelectorAll('[role="status"]'), ({ textContent }) => textContent).join("")
    const position = () => show.mock.lastCall?.[0].position ?? drawn().start.position
    let now = 1000
    const run = (count: number) =>
        act(async () => {
            for (let left = count; left > 0; left--) {
                now += 1000 / 60
                const due = [...frames.values()]
                frames.clear()
                due.forEach((callback) => callback(now))
            }
        })
    const key = (type: string, code: string) => {
        const event = new KeyboardEvent(type, { code, bubbles: true, cancelable: true })
        stage().dispatchEvent(event)
        return event.defaultPrevented
    }

    it("walks by keys at the walking distance, around the furniture and the props", async () => {
        await toggle()
        await choose("歩くときの近さ")
        expect([stage().tabIndex, stage().getAttribute("aria-label")]).toEqual([0, expect.stringMatching(/\S/)])
        expect([...stage().classList]).toEqual(expect.arrayContaining(["touch-manipulation", "focus-visible:outline"]))
        stage().focus()
        expect(["ArrowUp", "ArrowLeft"].map((code) => key("keydown", code))).toEqual([true, true])
        await run(65)
        expect(position().x).toBeCloseTo(717 - (130 * 65) / 60, 3)
        key("keyup", "ArrowLeft")
        key("keydown", "ArrowRight")
        await run(60)
        // 案内人の PC（手前の縁が y 247）の前で止まる。物が無ければ、壁の前の y 241 まで行く
        expect(position().y).toBeGreaterThan(254.9)
        expect(position().y).toBeLessThan(259)
    })

    it("stops at the furniture", async () => {
        await toggle()
        await choose("歩くときの近さ")
        stage().focus()
        key("keydown", "ArrowUp")
        key("keydown", "ArrowLeft")
        await run(110)
        key("keyup", "ArrowUp")
        key("keydown", "ArrowDown")
        await run(60)
        // 廊下の長椅子の前で止まる
        expect(position().y).toBeGreaterThan(264.9)
        expect(position().y).toBeLessThanOrEqual(268)
    })

    it("opens the window of the prop that was tapped once the climber is there", async () => {
        await toggle()
        await choose("歩くときの近さ")
        const heading = () => container.querySelector('[role="dialog"] :is(h2, h3)')?.textContent
        expect(heading()).toBeUndefined()
        pick.mockReturnValue(drawn().model.propLabels.find(({ text }) => text === "階段")!.position)
        for (const type of ["pointerdown", "pointerup"]) {
            const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY: 50 })
            stage().dispatchEvent(Object.assign(event, { pointerId: 1, isPrimary: true, pointerType: "touch" }))
        }
        await run(300)
        expect(heading()).toBe("階段")
    })

    it("starts from the chosen floor, also after a walk on another", async () => {
        await toggle()
        await choose("歩くときの近さ")
        const first = drawn()
        await choose(findFloor("2f").label)
        expect(drawn().model.labels).not.toEqual(first.model.labels)
        await choose(findFloor("1f").label)
        expect(drawn().model.labels).toEqual(first.model.labels)
        expect(createScene.mock.calls.length - dispose.mock.calls.length).toBe(1)
    })

    const chosen = () => buttons().filter((button) => button.getAttribute("aria-pressed") === "true").map(({ textContent }) => textContent)
    const stairs = buildProps(layoutFloor(findFloor("2f"), []), []).find(({ kind }) => kind === "stairs")!
    // 1F の始まりからは、歩かずに階段に手が届く
    const goUp = async () => {
        vi.stubGlobal("matchMedia", (query: string) => Object.assign(new EventTarget(), { matches: query.includes("reduce") }))
        await choose("調べる（階段）")
        await choose("上の階へ（2F 経歴・技術）")
    }

    it("follows the floor of now with the buttons and the map, and still goes to the floor of a button", async () => {
        await toggle()
        await choose("歩くときの近さ")
        const first = drawn()
        const made = createScene.mock.calls.length
        await goUp()
        // 見本が作り直すと、もう 1 つ増える
        expect(createScene).toHaveBeenCalledTimes(made + 1)
        expect(drawn().start.position).toEqual(stairs.stand)
        expect([chosen(), map()!.getAttribute("data-floor")]).toEqual([["2F", "歩くときの近さ"], "2f"])

        await choose("1F")
        expect([drawn().model.labels, drawn().start]).toEqual([first.model.labels, first.start])
        expect([chosen(), map()!.getAttribute("data-floor")]).toEqual([["1F", "歩くときの近さ"], "1f"])
        expect(createScene.mock.calls.length - dispose.mock.calls.length).toBe(1)
    })

    it("goes on from the floor that was left, whatever floor the whole building shows", async () => {
        await toggle()
        await choose("歩くときの近さ")
        await goUp()
        const { labels } = drawn().model
        await choose("全体")
        await choose("1F")
        expect(map()!.getAttribute("data-floor")).toBe("1f")
        await choose("歩くときの近さ")
        expect([drawn().model.labels, drawn().start.position]).toEqual([labels, stairs.stand])
        expect([chosen(), map()!.getAttribute("data-floor")]).toEqual([["2F", "歩くときの近さ"], "2f"])
    })

    it("goes on from the floor that was left after the sample is closed and opened again", async () => {
        await toggle()
        await choose("歩くときの近さ")
        // 階のボタンで指定した階が残ると、開き直したときに続きより優先される
        await choose("2F")
        await choose("1F")
        await goUp()
        const { labels } = drawn().model
        const made = createScene.mock.calls.length
        await toggle()
        await toggle()
        expect(createScene).toHaveBeenCalledTimes(made + 1)
        expect([drawn().model.labels, drawn().start.position]).toEqual([labels, stairs.stand])
        expect([chosen(), map()!.getAttribute("data-floor")]).toEqual([["2F", "歩くときの近さ"], "2f"])
    })

    it("tells in a short message that the guidebook was asked for", async () => {
        await toggle()
        await choose("歩くときの近さ")
        const before = statuses()
        await choose("攻略本")
        expect(statuses()).not.toBe(before)
        expect(statuses()).toMatch(/\S/)
    })

    it("shows a short message and keeps the map when the walk cannot start", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {})
        await toggle()
        createScene.mockImplementation(() => { throw new Error("no WebGL") })
        await choose("歩くときの近さ")
        expect(statuses()).toMatch(/\S/)
        expect(statuses()).not.toContain("開けています")
        expect(map()).not.toBeNull()
    })

    const view = () => buttons().find(({ textContent }) => textContent?.startsWith("視点: "))

    it("switches the view of the same scene by a button that tells the view, with the way to walk in it", async () => {
        await toggle()
        await choose("歩くときの近さ")
        const [scenes, above] = [createScene.mock.calls.length, stage().getAttribute("aria-label")]
        expect(view()!.textContent).toBe("視点: 斜め上から")
        await press(view()!)
        await run(1)
        expect([view()!.textContent, show.mock.lastCall![0].eye]).toEqual(["視点: 一人称", { height: 50, pitch: 0 }])
        expect(stage().getAttribute("aria-label")).toContain("ドラッグ")
        await press(view()!)
        await run(1)
        expect([view()!.textContent, show.mock.lastCall![0].eye, stage().getAttribute("aria-label")]).toEqual(["視点: 斜め上から", null, above])
        expect(createScene).toHaveBeenCalledTimes(scenes)
    })

    it("tells the view that is drawn when the button is pressed while loading", async () => {
        let finish = () => {}
        load.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
        await act(async () => buttons()[0].click())
        await act(async () => buttons().find(({ textContent }) => textContent === "歩くときの近さ")!.click())
        await act(async () => view()!.click())
        finish()
        await settle()
        await run(1)
        expect(view()!.textContent).toBe(show.mock.lastCall?.[0].eye ? "視点: 一人称" : "視点: 斜め上から")
    })

    it("keeps the whole building a still picture", async () => {
        await toggle()
        await choose("全体")
        expect(view()).toBeUndefined()
        expect([stage().tabIndex, stage().getAttribute("aria-label"), live()]).toEqual([-1, null, null])
        expect(drawn().walking ?? false).toBe(false)
        expect(key("keydown", "ArrowLeft")).toBe(false)
        await run(30)
        expect(show).not.toHaveBeenCalled()
    })
})
