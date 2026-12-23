// 歩くときの入力と毎フレームの動き。位置と向きは lib/walk/motion.ts が決め、描くのと押した所を調べるのは scene.ts が受け持つ。

import { PREFERS_REDUCED_MOTION_QUERY } from "@/components/ds/motion-styles"
import type { Point } from "@/lib/building/layout"
import type { Model } from "@/lib/walk/model"
import { bobOf, cancel, EYE_HEIGHT, follow, isMoveKey, look, press, step, swingOf, type View, type Walker } from "@/lib/walk/motion"
import { propInReach, type Prop } from "@/lib/walk/props"
import { isBlocked, type World } from "@/lib/walk/world"

import { createScene, WALK_VIEW_LENGTH, type Pose } from "./scene"

export interface GameOptions {
    world: World
    props: readonly Prop[]
    model: Model
    start?: World["start"] // 省くと階の始まり
    onArrive(prop: Prop): void
    /** 手の届く物が変わったとき。始めた所で届く物は createGame の中で知らせる。 */
    onReach(prop: Prop | null): void
    /** 初めて歩いたときに 1 回。 */
    onWalk(): void
}

const FIRST_SECONDS = 1 / 60 // 止まっていた後の 1 フレーム目には、前の時刻が無い
const TAP_SLOP = 8 // 画面の px。これより動いたら押したことにしない

/** host を歩ける所にする。WebGL が使えないときは例外を投げる。 */
export function createGame(host: HTMLElement, { world, props, model, start = world.start, onArrive, onReach, onWalk }: GameOptions) {
    const { position, facing } = start
    const scene = createScene(host, { model, start, center: position, viewLength: WALK_VIEW_LENGTH, walking: true })
    let walker: Walker = { position, facing, path: [], goal: null, walked: 0, pitch: 0, aimed: false }
    let view: View = "above"
    let camera = position
    let clear = position // 物に触れていない、いちばん新しい場所
    let pressed: { id: number; at: Point; last: Point; looking: boolean } | null = null
    let handle: number | null = null
    let last: number | null = null
    let drawn = JSON.stringify({ position, facing, swing: 0, camera, mark: null, eye: null } satisfies Pose)
    const keys = new Set<string>()
    let reached: Prop | null = null
    let walked = false
    let paused = false

    const tellReach = () => {
        const prop = propInReach(world, props, walker.position)
        if (prop === reached) return
        reached = prop
        onReach(prop)
    }

    const tick = (now: number) => {
        handle = null
        const seconds = last === null ? FIRST_SECONDS : (now - last) / 1000
        last = now
        const looking = pressed?.looking ?? false
        const result = step(world, walker, keys, seconds, view, looking)
        walker = result.walker
        if (!isBlocked(world, walker.position)) clear = walker.position
        const reduced = window.matchMedia(PREFERS_REDUCED_MOTION_QUERY).matches
        const inside = view === "inside"
        camera = reduced || inside ? walker.position : follow(camera, walker.position, seconds)
        const pose: Pose = {
            position: walker.position,
            facing: walker.facing,
            swing: swingOf(walker),
            camera,
            mark: walker.path.at(-1) ?? null,
            eye: inside ? { height: EYE_HEIGHT + (reduced ? 0 : bobOf(walker)), pitch: walker.pitch } : null,
        }
        const next = JSON.stringify(pose)
        const changed = next !== drawn
        if (changed) {
            drawn = next
            scene.show(pose)
        }
        if (changed || keys.size > 0 || walker.path.length > 0 || (walker.goal && !looking)) request()
        else last = null
        // 知らせた先で dispose されてもよいように、描いて次のフレームを決めた後に呼ぶ
        if (!walked && walker.walked > 0) {
            walked = true
            onWalk()
        }
        tellReach()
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
        if (paused || target !== host || ctrlKey || altKey || metaKey || !isMoveKey(code)) return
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

    // 見回しは host の外で離しても終える
    const lift = ({ pointerId }: PointerEvent) => {
        if (pressed?.id !== pointerId) return
        // 見回している間に待たせた向き直りと知らせを再開する
        if (pressed.looking) request()
        pressed = null
    }

    listen<PointerEvent>(host, "pointerdown", ({ isPrimary, button, pointerId, clientX, clientY }) => {
        if (paused || !isPrimary) return
        const at = { x: clientX, y: clientY }
        pressed = button === 0 ? { id: pointerId, at, last: at, looking: false } : null
        if (pressed) host.focus({ preventScroll: true })
    })
    // host の外へ出てから戻る動きも数える
    listen<PointerEvent>(window, "pointermove", (event) => {
        if (pressed?.id !== event.pointerId) return
        // 右クリックのメニューなどで pointerup が届かなかったときは、ここで終える
        if (event.buttons === 0) return lift(event)
        if (!pressed.looking && travelled(pressed.at, event) <= TAP_SLOP) return
        if (view === "above") {
            pressed = null
            return
        }
        walker = look(walker, event.clientX - pressed.last.x, event.clientY - pressed.last.y)
        pressed.last = { x: event.clientX, y: event.clientY }
        pressed.looking = true
        request()
    })
    listen<PointerEvent>(host, "pointerup", (event) => {
        if (!pressed || pressed.id !== event.pointerId || pressed.looking) return
        const tapped = event.button === 0 && travelled(pressed.at, event) <= TAP_SLOP
        pressed = null
        if (!tapped) return
        const point = scene.pick(event.clientX, event.clientY)
        if (!point) return
        walker = press(world, props, walker, point, view)
        request()
    })
    listen(window, "pointerup", lift)
    listen(window, "pointercancel", lift)

    tellReach()

    return {
        /** 止めている間は、キーも押すのも受けない。視点は変えられる。 */
        setPaused(next: boolean) {
            paused = next
            if (!next) return
            release()
            pressed = null
            walker = cancel(walker)
            request()
        },
        /** 続きにする場所と向き。押して歩くと物の角をわずかにかすめることがあるので、そこは避ける。 */
        place: () => ({ position: clear, facing: walker.facing }),
        setView(next: View) {
            if (next === view) return
            view = next
            release()
            pressed = null
            walker = { ...cancel(walker), pitch: 0, aimed: false }
            // タッチで見回すときに、画面がスクロールしないようにする
            host.style.touchAction = view === "inside" ? "none" : ""
            request()
        },
        dispose() {
            host.style.touchAction = ""
            listeners.abort()
            if (handle !== null) cancelAnimationFrame(handle)
            scene.dispose()
        },
    }
}

export type Game = ReturnType<typeof createGame>
