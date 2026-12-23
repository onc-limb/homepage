// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { SceneOptions } from "@/components/walk/scene"
import { FLOORS, findFloor } from "@/lib/building/floors"
import { layoutFloor, projectTopDown } from "@/lib/building/layout"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildProps } from "@/lib/walk/props"
import { itemBoxes } from "@/lib/walk/shapes"

/**
 * /design の WalkScene の見本の contract tests. Reference: order.md AC-7, Issue #411 / AC-8, Issue #412
 * 描画（components/walk/scene）は丸ごと偽物にし、見本が渡す引数・片付け・失敗の扱いを確かめる。
 */

const dispose = vi.fn()
const createScene = vi.fn((_host: HTMLElement, _options: SceneOptions) => ({ dispose }))
const load = vi.fn(async () => {})

let container: HTMLElement
let root: Root

beforeEach(async () => {
    vi.resetAllMocks()
    createScene.mockImplementation(() => ({ dispose }))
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
        expect(drawn()).toMatchObject({ viewLength: 350, center: drawn().start.position })
        expect(createScene.mock.calls.length - dispose.mock.calls.length).toBe(1)
    })

    it.each(FLOORS)("shows the props and the furniture of $id, and the labels of the props only at the walking distance", async ({ id, label }) => {
        await toggle()
        await choose(label)
        await choose("全体")
        const whole = drawn().model
        await choose("歩くときの近さ")
        const near = drawn().model

        expect(whole.propLabels).toEqual([])
        // 部屋ごとに 1 つと階段。1F は机・本棚・額・受付・案内人の PC・入口の扉と階段
        expect(near.propLabels).toHaveLength(id === "1f" ? 7 : near.labels.length + 1)
        expect(near.propLabels.map(({ text }) => text)).toContain("階段")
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
