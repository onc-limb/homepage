// 歩くときの入力と毎フレームの動き。位置と向きは lib/walk/motion.ts が決め、描くのと押した所を調べるのは scene.ts が受け持つ。

import { PREFERS_REDUCED_MOTION_QUERY } from "@/components/ds/motion-styles"
import type { Point } from "@/lib/building/layout"
import type { Model } from "@/lib/walk/model"
import { cancel, follow, isMoveKey, press, step, swingOf, type Walker } from "@/lib/walk/motion"
import type { Prop } from "@/lib/walk/props"
import type { World } from "@/lib/walk/world"

import { createScene, type Pose } from "./scene"

export interface GameOptions {
    world: World
    props: readonly Prop[]
    model: Model
    viewLength: number
    onArrive(prop: Prop): void
}

const FIRST_SECONDS = 1 / 60 // 止まっていた後の 1 フレーム目には、前の時刻が無い
const TAP_SLOP = 8 // 画面の px。これより動いたら押したことにしない

/** host を歩ける所にする。WebGL が使えないときは例外を投げる。 */
export function createGame(host: HTMLElement, { world, props, model, viewLength, onArrive }: GameOptions) {
    const { position, facing } = world.start
    const scene = createScene(host, { model, start: world.start, center: position, viewLength, walking: true })
    let walker: Walker = { position, facing, path: [], goal: null, walked: 0 }
    let camera = position
    let pressed: { id: number; at: Point } | null = null
    let handle: number | null = null
    let last: number | null = null
    let drawn = JSON.stringify({ position, facing, swing: 0, camera, mark: null } satisfies Pose)
    const keys = new Set<string>()

    const tick = (now: number) => {
        handle = null
        const seconds = last === null ? FIRST_SECONDS : (now - last) / 1000
        last = now
        const result = step(world, walker, keys, seconds)
        walker = result.walker
        const reduced = window.matchMedia(PREFERS_REDUCED_MOTION_QUERY).matches
        camera = reduced ? walker.position : follow(camera, walker.position, seconds)
        const pose: Pose = {
            position: walker.position,
            facing: walker.facing,
            swing: swingOf(walker),
            camera,
            mark: walker.path.at(-1) ?? null,
        }
        const next = JSON.stringify(pose)
        const changed = next !== drawn
        if (changed) {
            drawn = next
            scene.show(pose)
        }
        if (changed || keys.size > 0 || walker.path.length > 0 || walker.goal) request()
        else last = null
        // 知らせた先で dispose されてもよいように、最後に呼ぶ
        if (result.arrived) onArrive(result.arrived)
    }
    const request = () => {
        handle ??= requestAnimationFrame(tick)
    }

    const listeners = new AbortController()
    const listen = <E extends Event>(target: EventTarget, type: string, listener: (event: E) => void) =>
        target.addEventListener(type, listener as EventListener, { signal: listeners.signal })
    const release = () => keys.clear()
    const travelled = (from: Point, { clientX, clientY }: PointerEvent) => Math.hypot(clientX - from.x, clientY - from.y)

    listen<KeyboardEvent>(host, "keydown", (event) => {
        const { target, code, ctrlKey, altKey, metaKey } = event
        if (target !== host || ctrlKey || altKey || metaKey || !isMoveKey(code)) return
        event.preventDefault()
        keys.add(code)
        walker = cancel(walker) // 次のフレームより前に離しても、歩く先は取り消す
        request()
    })
    listen<KeyboardEvent>(window, "keyup", ({ code, key }) => {
        // macOS は Meta を押している間に離したキーの keyup を届けない
        if (key === "Meta") release()
        keys.delete(code)
    })
    listen(host, "blur", release)
    listen(window, "blur", release)
    listen(document, "visibilitychange", release)

    listen<PointerEvent>(host, "pointerdown", ({ isPrimary, button, pointerId, clientX, clientY }) => {
        if (!isPrimary) return
        pressed = button === 0 ? { id: pointerId, at: { x: clientX, y: clientY } } : null
        if (pressed) host.focus({ preventScroll: true })
    })
    // host の外へ出てから戻る動きも数える
    listen<PointerEvent>(window, "pointermove", (event) => {
        if (pressed?.id === event.pointerId && travelled(pressed.at, event) > TAP_SLOP) pressed = null
    })
    listen<PointerEvent>(host, "pointercancel", ({ pointerId }) => {
        if (pressed?.id === pointerId) pressed = null
    })
    listen<PointerEvent>(host, "pointerup", (event) => {
        if (!pressed || pressed.id !== event.pointerId) return
        const tapped = event.button === 0 && travelled(pressed.at, event) <= TAP_SLOP
        pressed = null
        if (!tapped) return
        walker = press(world, props, walker, scene.pick(event.clientX, event.clientY))
        request()
    })

    return {
        dispose() {
            listeners.abort()
            if (handle !== null) cancelAnimationFrame(handle)
            scene.dispose()
        },
    }
}
