// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PREFERS_REDUCED_MOTION_QUERY } from "@/components/ds/motion-styles"
import { findFloor } from "@/lib/building/floors"
import { layoutFloor, type Point } from "@/lib/building/layout"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildModel } from "@/lib/walk/model"
import { buildProps, type Prop } from "@/lib/walk/props"
import { buildWorld } from "@/lib/walk/world"

import { createGame } from "../game"
import type { SceneOptions, WalkScene } from "../scene"

/**
 * createGame contract tests. Reference: order.md AC-2・AC-4・AC-6〜AC-10, Issue #413
 * 描画（scene.ts）を偽物にし、入力とフレームを順に送って、scene に渡す値と知らせを確かめる。
 */

type Shown = Parameters<WalkScene["show"]>[0]

const scene = vi.hoisted(() => ({ show: vi.fn(), pick: vi.fn(), dispose: vi.fn(), create: vi.fn() }))
vi.mock("../scene", () => ({ createScene: scene.create }))

// 1F の部屋と物の場所は、紙が無くても変わらない
const layout = layoutFloor(findFloor("1f"), [])
const props = buildProps(layout, [])
const solids = buildFurniture(layout, props).filter(({ passable }) => !passable)
const world = buildWorld(layout, [...props, ...solids].map(({ rect }) => rect))
const desk = props.find(({ kind }) => kind === "desk")!
const FLOOR: Point = { x: 400, y: 260 }
const FRAME = 1000 / 60

const onArrive = vi.fn<(prop: Prop) => void>()
const frames = new Map<number, FrameRequestCallback>()
let host: HTMLElement
let game: ReturnType<typeof createGame> | undefined
let now: number
let motion: EventTarget & { matches: boolean }

const start = () => (game = createGame(host, { world, props, model: buildModel(layout, world), viewLength: 350, onArrive }))
const frame = (ms = FRAME) => {
    now += ms
    const due = [...frames.values()]
    frames.clear()
    due.forEach((callback) => callback(now))
}
const run = (seconds: number) => Array.from({ length: Math.round(seconds * 60) }).forEach(() => frame())
const shown = (): Shown => scene.show.mock.lastCall![0]
const position = (): Point => scene.show.mock.lastCall?.[0].position ?? world.start.position
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

const key = (type: "keydown" | "keyup", code: string, init: KeyboardEventInit = {}, target: EventTarget = host) => {
    const event = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    return event
}
// jsdom には PointerEvent が無い
const pointer = (type: string, x: number, y: number, { pointerId = 1, isPrimary = true, button = 0 } = {}) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button })
    host.dispatchEvent(Object.assign(event, { pointerId, isPrimary, pointerType: "touch" }))
}
const tap = (point: Point) => {
    scene.pick.mockReturnValue(point)
    pointer("pointerdown", 100, 100)
    pointer("pointerup", 100, 100)
}

beforeEach(() => {
    vi.resetAllMocks()
    scene.create.mockImplementation((): WalkScene => ({ show: scene.show, pick: scene.pick, dispose: scene.dispose }))
    scene.pick.mockReturnValue(FLOOR)
    now = 1000
    let id = 0
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => (frames.set(++id, callback), id))
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => void frames.delete(handle))
    motion = Object.assign(new EventTarget(), { matches: false })
    vi.stubGlobal("matchMedia", (query: string) => (query === PREFERS_REDUCED_MOTION_QUERY ? motion : { matches: false }))
    host = document.body.appendChild(document.createElement("div"))
    host.tabIndex = 0
    host.append(document.createElement("input"))
})

afterEach(() => {
    game?.dispose()
    game = undefined
    frames.clear()
    host.remove()
    Reflect.deleteProperty(document, "hidden")
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe("keys", () => {
    it("walks while a key is held and never jumps after a long pause", () => {
        start()
        host.focus()
        expect(key("keydown", "ArrowLeft").defaultPrevented).toBe(true)
        key("keydown", "KeyW")
        frame()
        const before = position()
        expect(before.x).toBeCloseTo(world.start.position.x - 130 / 60, 3)
        frame(10_000)
        expect(distance(position(), before)).toBeCloseTo(6.5, 3)
    })

    it.each<[string, string, KeyboardEventInit, () => EventTarget]>([
        ["with Ctrl", "KeyA", { ctrlKey: true }, () => host],
        ["with Alt", "ArrowLeft", { altKey: true }, () => host],
        ["with Meta", "ArrowLeft", { metaKey: true }, () => host],
        ["in a control inside", "ArrowLeft", {}, () => host.querySelector("input")!],
        ["outside", "ArrowLeft", {}, () => document.body],
        ["that does not move", "Space", {}, () => host],
    ])("leaves a key %s alone", (_, code, init, target) => {
        start()
        host.focus()
        expect(key("keydown", code, init, target()).defaultPrevented).toBe(false)
        run(0.5)
        expect(position()).toEqual(world.start.position)
    })

    it.each<[string, () => void]>([
        ["the key goes up elsewhere", () => key("keyup", "ArrowLeft", {}, document.body)],
        ["Meta goes up", () => key("keyup", "MetaLeft", { key: "Meta" }, document.body)],
        ["the focus leaves", () => host.blur()],
        ["the window loses the focus", () => window.dispatchEvent(new Event("blur"))],
        ["the tab is hidden", () => {
            Object.defineProperty(document, "hidden", { configurable: true, value: true })
            document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
        }],
    ])("releases the key when %s", (_, leave) => {
        start()
        host.focus()
        key("keydown", "ArrowLeft")
        run(0.1)
        const before = position()
        expect(before).not.toEqual(world.start.position)
        leave()
        run(0.5)
        expect(position()).toEqual(before)
    })
})

describe("taps", () => {
    it("asks the scene for the pressed point, moves the focus without scrolling and marks the destination until it is there", () => {
        start()
        const focus = vi.spyOn(host, "focus")
        tap(FLOOR)
        expect(scene.pick).toHaveBeenCalledExactlyOnceWith(100, 100)
        expect(focus).toHaveBeenCalledWith({ preventScroll: true })
        frame()
        expect(shown().mark).toEqual(FLOOR)
        run(5)
        expect(shown()).toMatchObject({ position: FLOOR, mark: null })
        expect(onArrive).not.toHaveBeenCalled()
    })

    it.each<[string, boolean, () => void, number?]>([
        ["by another button", false, () => pointer("pointerup", 100, 100, { button: 2 }), 2],
        ["8px away", true, () => (pointer("pointermove", 108, 100), pointer("pointerup", 108, 100))],
        ["more than 8px away", false, () => pointer("pointerup", 106, 106)],
        ["after going far and coming back", false, () => (pointer("pointermove", 100, 120), pointer("pointerup", 100, 100))],
        ["after a cancel", false, () => (pointer("pointercancel", 100, 100), pointer("pointerup", 100, 100))],
        ["with a second finger in between", true, () => {
            pointer("pointerdown", 300, 300, { pointerId: 2, isPrimary: false })
            pointer("pointermove", 350, 350, { pointerId: 2, isPrimary: false })
            pointer("pointerup", 350, 350, { pointerId: 2, isPrimary: false })
            expect(scene.pick).not.toHaveBeenCalled()
            pointer("pointerup", 100, 100)
        }],
    ])("released %s walks: %s", (_, walks, release, button = 0) => {
        start()
        pointer("pointerdown", 100, 100, { button })
        release()
        run(0.5)
        expect(distance(position(), world.start.position) > 0).toBe(walks)
    })

    it("tells the pressed prop once when it is there", () => {
        start()
        tap({ x: desk.rect.x + 1, y: desk.rect.y + 1 })
        run(20)
        expect(onArrive.mock.calls.map(([prop]) => prop.id)).toEqual([desk.id])
        expect(shown()).toMatchObject({ position: desk.stand, mark: null })
    })

    it.each<[string, () => void]>([
        ["a key, even within one frame", () => (key("keydown", "KeyA"), key("keyup", "KeyA"))],
        ["another tap", () => tap(FLOOR)],
    ])("does not tell the prop after %s", (_, interrupt) => {
        start()
        tap(desk.rect)
        run(0.5)
        interrupt()
        run(20)
        expect(onArrive).not.toHaveBeenCalled()
        expect(shown().mark).toBeNull()
    })
})

describe("frames", () => {
    it("follows with the camera, and at once after the motion is reduced on the way", () => {
        start()
        host.focus()
        key("keydown", "KeyA")
        key("keydown", "KeyW")
        let camera = world.start.position
        for (let i = 0; i < 10; i++) {
            frame()
            const { position: to, camera: next } = shown()
            expect(next.x).toBeCloseTo(camera.x + (to.x - camera.x) * (8 / 60), 6)
            camera = next
        }
        expect(distance(camera, position())).toBeGreaterThan(1)
        motion.matches = true
        motion.dispatchEvent(new Event("change"))
        frame()
        expect(shown().camera).toEqual(position())
    })

    it("swings the legs while walking, puts them back and then stops drawing", () => {
        start()
        host.focus()
        key("keydown", "KeyA")
        key("keydown", "KeyW")
        frame()
        expect(Math.abs(shown().swing)).toBeCloseTo(Math.sin(130 / 60 / 7) * 0.6, 6)
        run(1)
        const swings = scene.show.mock.calls.map(([{ swing }]) => swing)
        expect(Math.min(...swings)).toBeLessThan(-0.5)
        expect(Math.max(...swings)).toBeGreaterThan(0.5)
        expect(Math.max(...swings.map(Math.abs))).toBeLessThanOrEqual(0.6)

        key("keyup", "KeyA")
        key("keyup", "KeyW")
        run(5)
        expect(shown().swing).toBeCloseTo(0, 6)
        expect(distance(shown().camera, position())).toBeLessThan(0.1)
        const drawn = scene.show.mock.calls.length
        run(1)
        expect(scene.show).toHaveBeenCalledTimes(drawn)
        expect(frames.size).toBe(0)
    })
})

describe("start and dispose", () => {
    it("draws a scene to walk in from the start of the floor", () => {
        start()
        const { position: center } = world.start
        const options: Partial<SceneOptions> = { start: world.start, center, viewLength: 350, walking: true }
        expect(scene.create).toHaveBeenCalledExactlyOnceWith(host, expect.objectContaining(options))
    })

    it("does nothing after dispose on the way to a prop", () => {
        start()
        tap(desk.rect)
        run(0.5)
        game!.dispose()
        expect([scene.dispose.mock.calls.length, frames.size]).toEqual([1, 0])
        const drawn = scene.show.mock.calls.length

        host.focus()
        expect(key("keydown", "KeyA").defaultPrevented).toBe(false)
        tap(FLOOR)
        run(20)
        expect(scene.show).toHaveBeenCalledTimes(drawn)
        expect(scene.pick).toHaveBeenCalledTimes(1)
        expect(onArrive).not.toHaveBeenCalled()
        game = undefined
    })

    it("can be disposed while it tells a prop", () => {
        start()
        onArrive.mockImplementation(() => {
            game!.dispose()
            scene.show.mockClear()
        })
        tap(desk.rect)
        run(20)
        expect(onArrive).toHaveBeenCalledTimes(1)
        expect([scene.show.mock.calls.length, frames.size]).toEqual([0, 0])
        game = undefined
    })
})
