// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PREFERS_REDUCED_MOTION_QUERY } from "@/components/ds/motion-styles"
import { findFloor } from "@/lib/building/floors"
import { layoutFloor, type Point } from "@/lib/building/layout"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildModel } from "@/lib/walk/model"
import { buildProps, propInReach, type Prop } from "@/lib/walk/props"
import { buildWorld, isBlocked } from "@/lib/walk/world"

import { createGame, type GameOptions } from "../game"
import type { SceneOptions, WalkScene } from "../scene"

/**
 * createGame contract tests. Reference: order.md AC-2・AC-4・AC-6〜AC-10, Issue #413 / AC-2・AC-6〜AC-8, Issue #414
 * 描画（scene.ts）を偽物にし、入力とフレームを順に送って、scene に渡す値と知らせを確かめる。
 */

type Shown = Parameters<WalkScene["show"]>[0]

const scene = vi.hoisted(() => ({ show: vi.fn(), pick: vi.fn(), dispose: vi.fn(), create: vi.fn() }))
vi.mock("../scene", () => ({ WALK_VIEW_LENGTH: 350, createScene: scene.create }))

// 1F の部屋と物の場所は、紙が無くても変わらない
const layout = layoutFloor(findFloor("1f"), [])
const props = buildProps(layout, [])
const solids = buildFurniture(layout, props).filter(({ passable }) => !passable)
const world = buildWorld(layout, [...props, ...solids].map(({ rect }) => rect))
const desk = props.find(({ kind }) => kind === "desk")!
const FLOOR: Point = { x: 400, y: 260 }
const FRAME = 1000 / 60

const onArrive = vi.fn<(prop: Prop) => void>()
const onReach = vi.fn<(prop: Prop | null) => void>()
const onWalk = vi.fn<() => void>()
const frames = new Map<number, FrameRequestCallback>()
let host: HTMLElement
let game: ReturnType<typeof createGame> | undefined
let now: number
let motion: EventTarget & { matches: boolean }

const start = (options: Partial<GameOptions> = {}) =>
    (game = createGame(host, { world, props, model: buildModel(layout, world), onArrive, onReach, onWalk, ...options }))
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
const pointer = (type: string, x: number, y: number, { pointerId = 1, isPrimary = true, button = 0, buttons = 1, target = host as EventTarget } = {}) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button, buttons })
    target.dispatchEvent(Object.assign(event, { pointerId, isPrimary, pointerType: "touch" }))
}
const tap = (point: Point | null) => {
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

describe("inside", () => {
    const enter = () => {
        start()
        host.focus()
        game!.setView("inside")
        frame()
    }
    const outside = { target: document.body } // host の外で動かす
    const angleOf = ({ x, y }: Point) => Math.atan2(y, x)

    it("switches the view in place, dropping the way, the prop and the held keys", () => {
        start()
        host.focus()
        tap(desk.rect)
        run(0.5)
        const before = shown()
        expect([before.eye, host.style.touchAction === "none"]).toEqual([null, false])
        game!.setView("inside")
        run(20)
        expect(shown()).toMatchObject({ position: before.position, facing: before.facing, mark: null, eye: { height: 50, pitch: 0 } })
        expect([onArrive.mock.calls.length, host.style.touchAction]).toEqual([0, "none"])

        key("keydown", "KeyW")
        run(0.2)
        const { position: moved, facing } = shown()
        expect(moved).not.toEqual(before.position)
        game!.setView("above")
        run(2)
        expect(shown()).toMatchObject({ position: moved, facing, eye: null })
        expect([frames.size, host.style.touchAction === "none"]).toEqual([0, false])
    })

    it.each(["pointerup", "pointercancel"])("looks around by a drag, even outside, until %s, and levels when it comes back inside", (end) => {
        enter()
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 120, 100, outside)
        frame()
        const from = shown()
        for (const type of ["pointerdown", "pointermove", "pointerup"]) pointer(type, 600, 600, { pointerId: 2, isPrimary: false })
        pointer("pointermove", 220, 140, outside)
        run(0.1)
        // 左を向くと、角度は減る
        expect(angleOf(shown().facing) - angleOf(from.facing)).toBeCloseTo(-0.5, 6)
        expect(shown().eye!.pitch - from.eye!.pitch).toBeCloseTo(0.2, 6)
        expect(frames.size).toBe(0) // 押したまま止まっている間も描かない
        const last = shown()
        pointer(end, 220, 140, outside)
        pointer("pointermove", 400, 400)
        run(1)
        expect([shown(), last.position]).toEqual([last, world.start.position])
        expect(scene.pick).not.toHaveBeenCalled()
        game!.setView("above")
        game!.setView("inside")
        frame()
        expect(shown().eye!.pitch).toBe(0)
    })

    it("takes a move of 8px as a tap, and walks to the pressed side of a wall", () => {
        enter()
        const { facing } = shown()
        scene.pick.mockReturnValue({ x: 300, y: 287 })
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 108, 100)
        frame()
        expect(shown().facing).toEqual(facing)
        pointer("pointerup", 108, 100)
        run(5)
        expect(shown().position).toEqual({ x: 300, y: 279 })
    })

    it("stops looking around when the pointer moves with no button after a lost pointerup", () => {
        enter()
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 200, 100)
        run(0.1)
        const last = shown()
        pointer("pointermove", 300, 100, { buttons: 0 })
        pointer("pointermove", 400, 100)
        run(0.1)
        expect(shown()).toEqual(last)
    })

    it("drops the press when the view changes, and never turns by a drag from above", () => {
        enter()
        const { position: at, facing } = shown()
        pointer("pointerdown", 100, 100)
        game!.setView("above")
        pointer("pointerup", 100, 100)
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 300, 100)
        pointer("pointerup", 300, 100)
        run(2)
        expect(shown()).toMatchObject({ position: at, facing })
        expect(scene.pick).not.toHaveBeenCalled()
    })

    it("does not walk when a drag comes back to where it started and ends on the host", () => {
        enter()
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 200, 100)
        pointer("pointermove", 100, 100)
        pointer("pointerup", 100, 100)
        run(5)
        expect(scene.pick).not.toHaveBeenCalled()
        expect(position()).toEqual(world.start.position)
    })

    it.each<[string, () => EventTarget]>([
        ["on the host", () => host],
        ["outside", () => document.body],
    ])("keeps looking where it was dragged on the way to a prop, and tells the prop once after it ends %s", (_, target) => {
        enter()
        tap(desk.rect)
        run(0.2)
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 300, 100)
        frame()
        const { facing } = shown()
        run(20)
        expect(shown()).toMatchObject({ position: desk.stand, facing })
        expect([onArrive.mock.calls.length, frames.size]).toEqual([0, 0])
        pointer("pointerup", 300, 100, { target: target() })
        run(5)
        expect(onArrive.mock.calls.map(([prop]) => prop.id)).toEqual([desk.id])
    })

    it("changes nothing when the ceiling or the sky is pressed on the way", () => {
        enter()
        tap(FLOOR)
        run(0.2)
        tap(null)
        run(5)
        expect(position()).toEqual(FLOOR)
    })

    it("sways the eye while walking, not when the motion is reduced, and stops drawing at rest", () => {
        enter()
        const heights = () => scene.show.mock.calls.map(([{ eye }]) => eye.height)
        key("keydown", "KeyW")
        frame()
        expect(shown().eye!.height).toBeCloseTo(50 + Math.sin(130 / 60 / 7) * 0.6, 6)
        run(1)
        expect([Math.min(...heights()), Math.max(...heights())]).toEqual([expect.closeTo(49.4, 1), expect.closeTo(50.6, 1)])
        expect(shown().camera).toEqual(position())
        motion.matches = true
        scene.show.mockClear()
        run(1)
        expect(new Set(heights())).toEqual(new Set([50]))
        motion.matches = false
        key("keyup", "KeyW")
        run(1)
        expect([shown().eye!.height, frames.size]).toEqual([50, 0])
    })
})

describe("prop in reach", () => {
    it("tells the prop at the start at once, and then only when it changes on the way", () => {
        start()
        expect(onReach.mock.calls.map(([prop]) => prop?.id)).toEqual(["stairs"])
        tap(desk.rect)
        run(20)
        const passed = [world.start.position, ...scene.show.mock.calls.map(([{ position }]) => position)]
        const near = passed.map((at) => propInReach(world, props, at)?.id ?? null)
        const told = onReach.mock.calls.map(([prop]) => prop?.id ?? null)
        expect(told).toEqual(near.filter((id, i) => i === 0 || id !== near[i - 1]))
        expect(told).toContain(null)
        expect(told.at(-1)).toBe(desk.id)
    })
})

describe("first walk", () => {
    it("is told once, and not by turning in place", () => {
        start()
        host.focus()
        game!.setView("inside")
        key("keydown", "ArrowLeft")
        run(0.2)
        key("keyup", "ArrowLeft")
        expect(shown().facing).not.toEqual(world.start.facing)
        expect(onWalk).not.toHaveBeenCalled()
        for (const code of ["KeyW", "KeyS"]) {
            key("keydown", code)
            run(0.2)
            key("keyup", code)
            run(0.2)
        }
        expect(onWalk).toHaveBeenCalledTimes(1)
    })
})

describe("pause", () => {
    it.each<[string, () => void]>([
        ["a held key", () => key("keydown", "ArrowLeft")],
        ["the way to a prop", () => tap(desk.rect)],
    ])("drops %s, takes no key or tap until it ends, and walks again after it", (_, walk) => {
        start()
        host.focus()
        walk()
        run(0.5)
        const { position: at } = game!.place()
        expect(at).not.toEqual(world.start.position)

        game!.setPaused(true)
        run(5)
        expect([game!.place().position, shown().mark, frames.size]).toEqual([at, null, 0])
        key("keydown", "ArrowLeft")
        key("keyup", "ArrowLeft")
        tap(FLOOR)
        run(1)
        expect([game!.place().position, frames.size]).toEqual([at, 0])

        game!.setPaused(false)
        run(20)
        expect(game!.place().position).toEqual(at)
        expect(onArrive).not.toHaveBeenCalled()
        tap(FLOOR)
        run(5)
        expect(game!.place().position).toEqual(FLOOR)
    })

    it("ends a drag and takes no other, while the view still changes", () => {
        start()
        game!.setView("inside")
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 200, 100)
        frame()
        const { facing } = shown()
        expect(facing).not.toEqual(world.start.facing)

        game!.setPaused(true)
        pointer("pointermove", 300, 100)
        pointer("pointerup", 300, 100)
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 300, 100)
        run(1)
        expect(game!.place().facing).toEqual(facing)
        game!.setView("above")
        run(1)
        expect([shown().eye, frames.size]).toEqual([null, 0])
        game!.setView("inside")
        run(1)
        expect([shown().eye, frames.size]).toEqual([{ height: 50, pitch: 0 }, 0])
        pointer("pointerup", 300, 100)

        game!.setPaused(false)
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 200, 100)
        frame()
        expect(shown().facing).not.toEqual(facing)
    })
})

describe("start and dispose", () => {
    it("starts from a given place, and tells the place where it is now", () => {
        const place = { position: FLOOR, facing: { x: 0, y: -1 } }
        start({ start: place })
        expect(scene.create).toHaveBeenCalledExactlyOnceWith(host, expect.objectContaining({ start: place, center: FLOOR }))
        expect(game!.place()).toEqual(place)
        host.focus()
        key("keydown", "ArrowLeft")
        run(0.2)
        expect(distance(position(), FLOOR)).toBeCloseTo(130 * 0.2, 3)
        expect(game!.place()).toEqual({ position: shown().position, facing: shown().facing })
    })

    it("never tells a place that touches something, also when the way to a tap grazes a corner", () => {
        start()
        tap({ x: 560, y: 510 })
        let grazed = 0
        for (let left = 330; left > 0; left--) {
            frame()
            if (isBlocked(world, position())) grazed++
            expect(isBlocked(world, game!.place().position)).toBe(false)
            expect(distance(game!.place().position, position())).toBeLessThan(10)
        }
        expect(grazed).toBeGreaterThan(0)
    })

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

    it("does nothing after dispose while it looks around inside", () => {
        start()
        host.focus()
        game!.setView("inside")
        frame()
        pointer("pointerdown", 100, 100)
        pointer("pointermove", 200, 100)
        expect(frames.size).toBe(1)
        game!.dispose()
        expect(frames.size).toBe(0)
        const drawn = scene.show.mock.calls.length

        pointer("pointermove", 300, 100, { target: window })
        pointer("pointerup", 300, 100)
        tap(FLOOR)
        key("keydown", "KeyW")
        expect(frames.size).toBe(0)
        run(1)
        expect(scene.show).toHaveBeenCalledTimes(drawn)
        expect(scene.pick).not.toHaveBeenCalled()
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
