// 山荘を歩く登山者の位置と向きを決める純粋関数だけを置くモジュール。入力と描き方は game.ts と scene.ts が持つ。
// 座標は layout.ts の傾ける前のもの。向きは長さ 1 のベクトルで表す。

import type { Point, Rect } from "../building/layout"
import type { Prop, PropKind } from "./props"
import { CHARACTER_RADIUS, findPath, isBlocked, isClear, move, type World } from "./world"

export type View = "above" | "inside" // 斜め上からと一人称

export const EYE_HEIGHT = 50

export interface Walker {
    position: Point
    facing: Point
    path: Point[] // これから通る角
    goal: Prop | null // 着いたら知らせる物
    walked: number // 歩き続けている長さ。脚と一人称の目の揺れに使う
    pitch: number // 一人称の上下の向き（rad、上が正）
    aimed: boolean // 上下の向きを物に合わせた後。歩き出したら水平に戻す
}

const SPEED = 130
const MAX_SECONDS = 0.05 // タブを裏に回して戻っても飛ばないようにする
const WALK_TURN: Record<View, number> = { above: 12, inside: 3.2 } // 一人称は酔わないようにゆっくり向く
const GOAL_TURN = 6
const KEY_TURN = 2.4
const DRAG_TURN = 0.005 // 画面の 1px あたりの rad
const MAX_PITCH = 1.1
const PITCH_RATE = 8
const PITCH_SNAP = 0.005
const BOB = { length: 7, height: 0.6 }
// 物に着いて見る高さ
const LOOK_HEIGHTS: Record<PropKind, number> = {
    desk: 26, reception: 28, bookshelf: 32, frame: 38, "guide-pc": 34, stairs: 40, entrance: 42, board: 28,
}
const CAMERA_RATE = 8
const CAMERA_SNAP = 0.05 // ここまで寄ったら合わせて、描くのを止められるようにする
const SWING = { length: 7, angle: 0.6 }
const PROP_MARGIN = 4
const FACE_TOLERANCE = 0.01
// 一人称では壁際の大きい家具の正面も押せるので、遠くまで探す
const FOOT_SEARCH = { step: 4, limit: { above: 80, inside: 100 }, sideways: 8 }

// 斜め上から見た画面の上下左右を、layout の向きにする
const DIRECTIONS = [
    { codes: ["ArrowUp", "KeyW"], x: -1, y: -1 },
    { codes: ["ArrowDown", "KeyS"], x: 1, y: 1 },
    { codes: ["ArrowRight", "KeyD"], x: 1, y: -1 },
    { codes: ["ArrowLeft", "KeyA"], x: -1, y: 1 },
]

// 一人称は、向いている方を基準にする
const INSIDE_KEYS = [
    { codes: ["ArrowUp", "KeyW"], ahead: 1, aside: 0, spin: 0 },
    { codes: ["ArrowDown", "KeyS"], ahead: -1, aside: 0, spin: 0 },
    { codes: ["KeyD"], ahead: 0, aside: 1, spin: 0 },
    { codes: ["KeyA"], ahead: 0, aside: -1, spin: 0 },
    { codes: ["ArrowRight"], ahead: 0, aside: 0, spin: 1 },
    { codes: ["ArrowLeft"], ahead: 0, aside: 0, spin: -1 },
]

export const isMoveKey = (code: string): boolean => DIRECTIONS.some(({ codes }) => codes.includes(code))

export const cancel = (walker: Walker): Walker => ({ ...walker, path: [], goal: null })

const same = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y

// 打ち消し合うと長さ 0 になる
function unit(x: number, y: number): Point {
    const length = Math.hypot(x, y)
    return length === 0 ? { x: 0, y: 0 } : { x: x / length, y: y / length }
}

// 正の角は右を向く
const rotate = ({ x, y }: Point, by: number): Point => ({
    x: x * Math.cos(by) - y * Math.sin(by),
    y: x * Math.sin(by) + y * Math.cos(by),
})

function turn(facing: Point, to: Point, limit: number): Point {
    if (same(to, { x: 0, y: 0 })) return facing
    const angle = Math.atan2(facing.x * to.y - facing.y * to.x, facing.x * to.x + facing.y * to.y)
    if (Math.abs(angle) <= limit) return to
    return rotate(facing, Math.sign(angle) * limit)
}

function tilt(pitch: number, to: number, seconds: number): number {
    const next = pitch + (to - pitch) * Math.min(1, seconds * PITCH_RATE)
    return Math.abs(to - next) < PITCH_SNAP ? to : next
}

function walkedTo(walker: Walker, position: Point, facing: Point, seconds: number): Walker {
    const length = Math.hypot(position.x - walker.position.x, position.y - walker.position.y)
    const pitch = walker.aimed && length > 0 ? tilt(walker.pitch, 0, seconds) : walker.pitch
    return { ...walker, position, facing, walked: length > 0 ? walker.walked + length : 0, pitch, aimed: walker.aimed && pitch !== 0 }
}

const heldOf = <K extends { codes: string[] }>(table: K[], keys: ReadonlySet<string>): K[] =>
    table.filter(({ codes }) => codes.some((code) => keys.has(code)))

const total = <K>(items: K[], of: (item: K) => number): number => items.reduce((sum, item) => sum + of(item), 0)

const keyMove = (world: World, { position }: Walker, way: Point, seconds: number): Point =>
    move(world, position, { x: way.x * SPEED * seconds, y: way.y * SPEED * seconds })

// キーを押していないときは null
function keyedAbove(world: World, walker: Walker, keys: ReadonlySet<string>, seconds: number): Walker | null {
    const held = heldOf(DIRECTIONS, keys)
    if (held.length === 0) return null
    const way = unit(total(held, ({ x }) => x), total(held, ({ y }) => y))
    const position = keyMove(world, walker, way, seconds)
    return walkedTo(walker, position, turn(walker.facing, way, WALK_TURN.above * seconds), seconds)
}

function keyedInside(world: World, walker: Walker, keys: ReadonlySet<string>, seconds: number): Walker | null {
    const held = heldOf(INSIDE_KEYS, keys)
    if (held.length === 0) return null
    const facing = rotate(walker.facing, total(held, ({ spin }) => spin) * KEY_TURN * seconds)
    const [ahead, aside] = [total(held, (key) => key.ahead), total(held, (key) => key.aside)]
    const way = unit(facing.x * ahead - facing.y * aside, facing.y * ahead + facing.x * aside)
    const position = keyMove(world, walker, way, seconds)
    return walkedTo(walker, position, facing, seconds)
}

export function step(
    world: World,
    walker: Walker,
    keys: ReadonlySet<string>,
    elapsed: number,
    view: View = "above",
    looking = false // 見回している間は、自分では向きを変えない
): { walker: Walker; arrived: Prop | null } {
    const seconds = Math.min(elapsed, MAX_SECONDS)
    const keyed = (view === "inside" ? keyedInside : keyedAbove)(world, walker, keys, seconds)
    if (keyed) return { walker: cancel(keyed), arrived: null }

    const [corner, ...rest] = walker.path
    if (corner) {
        const reach = SPEED * seconds
        const { x, y } = walker.position
        const left = Math.hypot(corner.x - x, corner.y - y)
        const way = unit(corner.x - x, corner.y - y)
        // 角には座標をそのまま入れて、丸め誤差で次の線分が壁にかからないようにする
        const position = left <= reach ? { ...corner } : { x: x + way.x * reach, y: y + way.y * reach }
        const facing = looking ? walker.facing : turn(walker.facing, way, WALK_TURN[view] * seconds)
        const next = walkedTo(walker, position, facing, seconds)
        return { walker: left <= reach ? { ...next, path: rest } : next, arrived: null }
    }

    const stopped = { ...walker, walked: 0 }
    if (!walker.goal || looking) return { walker: stopped, arrived: null }
    const { rect, kind } = walker.goal
    const [dx, dy] = [rect.x + rect.w / 2 - walker.position.x, rect.y + rect.h / 2 - walker.position.y]
    const way = unit(dx, dy)
    const facing = turn(walker.facing, way, GOAL_TURN * seconds)
    const aim = view === "inside" ? Math.atan2(LOOK_HEIGHTS[kind] - EYE_HEIGHT, Math.hypot(dx, dy)) : walker.pitch
    const pitch = tilt(walker.pitch, aim, seconds)
    const done = facing === way && pitch === aim
    return { walker: { ...stopped, facing, pitch, aimed: view === "inside", goal: done ? null : walker.goal }, arrived: done ? walker.goal : null }
}

// つかんで動かすので、右へ動かすと左を、下へ動かすと上を向く
export function look(walker: Walker, dx: number, dy: number): Walker {
    const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, walker.pitch + dy * DRAG_TURN))
    return { ...walker, facing: rotate(walker.facing, -dx * DRAG_TURN), pitch, aimed: false }
}

const within = ({ x, y, w, h }: Rect, point: Point, margin: number): boolean =>
    point.x >= x - margin && point.x <= x + w + margin && point.y >= y - margin && point.y <= y + h + margin

const onFace = (at: number, face: number): boolean => Math.abs(at - face) < FACE_TOLERANCE

const onOutline = ({ x, y, w, h }: Rect, point: Point): boolean =>
    onFace(point.x, x) || onFace(point.x, x + w) || onFace(point.y, y) || onFace(point.y, y + h)

// 押した面の外向きの向き。斜め上から見えるのは +x と +y の面だけで、上面を押したときもどちらかにする
function sideOf({ x, y, w, h }: Rect, point: Point, view: View): Point {
    if (onFace(point.x, x + w)) return { x: 1, y: 0 }
    if (onFace(point.y, y + h)) return { x: 0, y: 1 }
    if (view === "inside" && onFace(point.x, x)) return { x: -1, y: 0 }
    if (view === "inside" && onFace(point.y, y)) return { x: 0, y: -1 }
    return w < h ? { x: 1, y: 0 } : { x: 0, y: 1 }
}

// 1 ずつ見れば、厚さ 6 の壁を飛び越えない
function crossesWall({ walls }: World, from: Point, to: Point): boolean {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y))
    return Array.from({ length: steps }, (_, i) => (i + 1) / steps).some((ratio) => {
        const at = { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio }
        return walls.some(({ rect }) => within(rect, at, 0))
    })
}

// 押した面の足元。面そのものを目的地にすると、壁の向こう側の方が近いことがあるので、体の半径だけ手前にする
function footOfWall(world: World, rect: Rect, point: Point, view: View): Point {
    const side = sideOf(rect, point, view)
    const foot = (away: number, along: number): Point =>
        side.x
            ? { x: rect.x + (side.x > 0 ? rect.w : 0) + side.x * (CHARACTER_RADIUS + away), y: point.y + along }
            : { x: point.x + along, y: rect.y + (side.y > 0 ? rect.h : 0) + side.y * (CHARACTER_RADIUS + away) }
    // 一人称ではどの面も押せるので、面から離すうちに壁を抜けて隣の部屋へ出ないことも確かめる
    const wallsOnly: World = { ...world, obstacles: [] }
    const isOpen = (away: number, along: number) =>
        !isBlocked(world, foot(away, along)) && (view === "above" || isClear(wallsOnly, foot(0, along), foot(away, along)))
    // 足元がふさがっているときは、壁の反対側へ回り込まないように、面から離れた空いている所にする。
    // 横へずらすと別の部屋に入ることがあるので、正面に無いときだけにする
    for (const along of [0, -CHARACTER_RADIUS, CHARACTER_RADIUS]) {
        for (let away = 0; away <= FOOT_SEARCH.limit[view]; away += FOOT_SEARCH.step) {
            if (isOpen(away, along)) return foot(away, along)
        }
    }
    if (view === "above") return foot(0, 0)
    // 一人称では、家具の並ぶ壁も正面から押せる。同じ部屋の中で、壁に沿って空いている所を探す
    for (let n = 2; n <= FOOT_SEARCH.sideways; n++) {
        for (const along of [-n * CHARACTER_RADIUS, n * CHARACTER_RADIUS]) {
            for (let away = 0; away <= FOOT_SEARCH.limit[view]; away += FOOT_SEARCH.step) {
                const at = foot(away, along)
                if (!isBlocked(world, at) && !crossesWall(world, foot(0, 0), at)) return at
            }
        }
    }
    return foot(0, 0)
}

export function press(world: World, props: readonly Prop[], walker: Walker, point: Point, view: View = "above"): Walker {
    const pressed = (rect: Rect) => within(rect, point, FACE_TOLERANCE)
    // 一人称では扉の上も壁になる。扉の所の床と区別するために、面の上の点に限る
    const wall =
        world.walls.map(({ rect }) => rect).find(pressed) ??
        (view === "inside" ? world.doors.find((rect) => pressed(rect) && onOutline(rect, point)) : undefined)
    // 一人称で壁の側面を押したときは、余白に入っていても、壁の向こうの物は選ばない
    const onSide = view === "inside" && wall !== undefined && onOutline(wall, point)
    const prop = props.find(({ rect, stand }) => within(rect, point, PROP_MARGIN) && !(onSide && crossesWall(world, point, stand)))
    const to = prop ? prop.stand : wall ? footOfWall(world, wall, point, view) : point
    const path = findPath(world, walker.position, to)
    const end = path.at(-1) ?? walker.position
    return { ...walker, path, goal: prop && same(end, prop.stand) ? prop : null }
}

export const swingOf = ({ walked }: Walker): number => Math.sin(walked / SWING.length) * SWING.angle

export const bobOf = ({ walked }: Walker): number => Math.sin(walked / BOB.length) * BOB.height

export function follow(camera: Point, to: Point, elapsed: number): Point {
    const ratio = Math.min(1, Math.min(elapsed, MAX_SECONDS) * CAMERA_RATE)
    const next = { x: camera.x + (to.x - camera.x) * ratio, y: camera.y + (to.y - camera.y) * ratio }
    return Math.hypot(to.x - next.x, to.y - next.y) < CAMERA_SNAP ? to : next
}
