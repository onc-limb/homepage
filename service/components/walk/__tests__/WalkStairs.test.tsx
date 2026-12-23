// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import type * as THREE from "three"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { getEntries } from "@/lib/building/entries"
import { FLOORS } from "@/lib/building/floors"
import { layoutFloor } from "@/lib/building/layout"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildProps } from "@/lib/walk/props"

import { WalkScreen } from "../WalkScreen"

/**
 * 階を移るときの片付けの contract test. Reference: order.md AC-6, Issue #415
 * 本物の scene.ts で描き、scene.test.ts と同じく WebGLRenderer と canvas の 2D だけを偽物にして、GPU に載る物を数える。
 */

const { FakeRenderer, live, renderers } = vi.hoisted(() => {
    const live = new Set<object>() // どの描画器のものでも、捨てられていないもの
    const renderers = { alive: 0, most: 0 }
    class FakeRenderer {
        domElement = document.createElement("canvas")
        localClippingEnabled = false
        setPixelRatio = () => {}
        setSize = () => {}
        forceContextLoss = () => {}
        constructor() {
            renderers.alive++
            renderers.most = Math.max(renderers.most, renderers.alive)
        }
        dispose() {
            renderers.alive--
        }
        render(scene: THREE.Scene) {
            scene.traverse((object) => {
                const { isMesh, geometry, material } = object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>
                // Sprite の geometry は three が全体で 1 つだけ持つので数えない
                for (const resource of [isMesh && geometry, material, material?.map]) {
                    if (!resource || live.has(resource)) continue
                    live.add(resource)
                    resource.addEventListener("dispose", () => void live.delete(resource))
                }
            })
        }
    }
    return { FakeRenderer, live, renderers }
})
vi.mock("three", async (importOriginal) => ({ ...(await importOriginal<typeof THREE>()), WebGLRenderer: FakeRenderer }))

const frames = new Map<number, FrameRequestCallback>()

beforeEach(() => {
    let id = 0
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => (frames.set(++id, callback), id))
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => void frames.delete(handle))
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: false }))
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
    vi.stubGlobal("getComputedStyle", () => ({ fontFamily: "Font", getPropertyValue: () => "#123456" }))
    Object.defineProperty(document, "fonts", { configurable: true, value: new EventTarget() })
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400)
    const context = { fillRect() {}, strokeRect() {}, fillText() {}, scale() {}, measureText: () => ({ width: 50 }) }
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never)
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

it("keeps one scene alive, and as many resources on each of three rounds of the five floors", async () => {
    const entries = await getEntries()
    const floors = FLOORS.map((floor) => {
        const own = entries.filter((entry) => entry.floor === floor.id)
        const layout = layoutFloor(floor, own)
        const props = buildProps(layout, own)
        return { layout, props, furniture: buildFurniture(layout, props) }
    })
    const [onFloor, onFail] = [vi.fn(), vi.fn()]
    const container = document.body.appendChild(document.createElement("div"))
    const root = createRoot(container)
    await act(async () => root.render(<WalkScreen floors={floors} floor="b1" onGuide={() => {}} onFail={onFail} onFloor={onFloor} />))
    await act(async () => vi.dynamicImportSettled())
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })

    const press = (start: string) =>
        act(async () => Array.from(container.querySelectorAll("button")).find(({ textContent }) => textContent!.startsWith(start))!.click())
    const draw = () =>
        act(async () => {
            const due = [...frames.values()]
            frames.clear()
            due.forEach((callback) => callback(1000))
        })
    const move = async (way: string) => {
        await press("調べる（階段）")
        await press(way)
        for (let i = 0; i < 2; i++) await act(async () => void vi.advanceTimersByTime(250))
        // 一人称だけで描く物も載せる
        for (let i = 0; i < 2; i++) {
            await press("視点")
            await draw()
        }
        expect(renderers.alive).toBe(1)
        return live.size
    }
    const round = async () => {
        const counts: number[] = []
        for (const way of [...Array(4).fill("上の階へ"), ...Array(4).fill("下の階へ")]) counts.push(await move(way))
        return counts
    }
    const first = await round()
    expect(Math.min(...first)).toBeGreaterThan(0)
    expect([await round(), await round()]).toEqual([first, first])
    const tour = ["1f", "2f", "3f", "rf", "3f", "2f", "1f", "b1"]
    expect(onFloor.mock.calls.flat()).toEqual(["b1", ...tour, ...tour, ...tour])

    await act(async () => root.unmount())
    container.remove()
    expect([renderers.most, renderers.alive, live.size, onFail.mock.calls.length]).toEqual([1, 0, 0, 0])
}, 60_000)
