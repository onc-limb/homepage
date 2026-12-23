// 山荘を歩く登山者の位置と向きを決める純粋関数だけを置くモジュール。入力と描き方は game.ts と scene.ts が持つ。
// 座標は layout.ts の傾ける前のもの。向きは長さ 1 のベクトルで表す。

import type { Point, Rect } from "../building/layout"
import type { Prop } from "./props"
import { findPath, isBlocked, move, type World } from "./world"

export interface Walker {
    position: Point
    facing: Point
    path: Point[] // これから通る角
    goal: Prop | null // 着いたら知らせる物
    walked: number // 歩き続けている長さ。脚の振れに使う
}

const SPEED = 130
const MAX_SECONDS = 0.05 // タブを裏に回して戻っても飛ばないようにする
const WALK_TURN = 12
const GOAL_TURN = 6
const CAMERA_RATE = 8
const CAMERA_SNAP = 0.05 // ここまで寄ったら合わせて、描くのを止められるようにする
const SWING = { length: 7, angle: 0.6 }
const PROP_MARGIN = 4
const FACE_TOLERANCE = 0.01
const BODY_RADIUS = 8 // world.ts の当たりの半径
const FOOT_SEARCH = { step: 4, limit: 80 }

// 斜め上から見た画面の上下左右を、layout の向きにする
const DIRECTIONS = [
    { codes: ["ArrowUp", "KeyW"], x: -1, y: -1 },
    { codes: ["ArrowDown", "KeyS"], x: 1, y: 1 },
    { codes: ["ArrowRight", "KeyD"], x: 1, y: -1 },
    { codes: ["ArrowLeft", "KeyA"], x: -1, y: 1 },
]

export const isMoveKey = (code: string): boolean => DIRECTIONS.some(({ codes }) => codes.includes(code))

export const cancel = (walker: Walker): Walker => ({ ...walker, path: [], goal: null })

const same = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y

// 打ち消し合うと長さ 0 になる
function unit(x: number, y: number): Point {
    const length = Math.hypot(x, y)
    return length === 0 ? { x: 0, y: 0 } : { x: x / length, y: y / length }
}

function turn(facing: Point, to: Point, limit: number): Point {
    if (same(to, { x: 0, y: 0 })) return facing
    const angle = Math.atan2(facing.x * to.y - facing.y * to.x, facing.x * to.x + facing.y * to.y)
    if (Math.abs(angle) <= limit) return to
    const by = Math.sign(angle) * limit
    return { x: facing.x * Math.cos(by) - facing.y * Math.sin(by), y: facing.x * Math.sin(by) + facing.y * Math.cos(by) }
}

function walkedTo(walker: Walker, position: Point, way: Point, seconds: number): Walker {
    const length = Math.hypot(position.x - walker.position.x, position.y - walker.position.y)
    return {
        ...walker,
        position,
        facing: turn(walker.facing, way, WALK_TURN * seconds),
        walked: length > 0 ? walker.walked + length : 0,
    }
}

export function step(
    world: World,
    walker: Walker,
    keys: ReadonlySet<string>,
    elapsed: number
): { walker: Walker; arrived: Prop | null } {
    const seconds = Math.min(elapsed, MAX_SECONDS)
    const reach = SPEED * seconds
    const held = DIRECTIONS.filter(({ codes }) => codes.some((code) => keys.has(code)))
    if (held.length > 0) {
        const way = unit(held.reduce((sum, { x }) => sum + x, 0), held.reduce((sum, { y }) => sum + y, 0))
        const position = move(world, walker.position, { x: way.x * reach, y: way.y * reach })
        return { walker: cancel(walkedTo(walker, position, way, seconds)), arrived: null }
    }

    const [corner, ...rest] = walker.path
    if (corner) {
        const { x, y } = walker.position
        const left = Math.hypot(corner.x - x, corner.y - y)
        const way = unit(corner.x - x, corner.y - y)
        // 角には座標をそのまま入れて、丸め誤差で次の線分が壁にかからないようにする
        const position = left <= reach ? { ...corner } : { x: x + way.x * reach, y: y + way.y * reach }
        const next = walkedTo(walker, position, way, seconds)
        return { walker: left <= reach ? { ...next, path: rest } : next, arrived: null }
    }

    const stopped = { ...walker, walked: 0 }
    if (!walker.goal) return { walker: stopped, arrived: null }
    const { rect } = walker.goal
    const way = unit(rect.x + rect.w / 2 - walker.position.x, rect.y + rect.h / 2 - walker.position.y)
    const facing = turn(walker.facing, way, GOAL_TURN * seconds)
    const done = facing === way
    return { walker: { ...stopped, facing, goal: done ? null : walker.goal }, arrived: done ? walker.goal : null }
}

const within = ({ x, y, w, h }: Rect, point: Point, margin: number): boolean =>
    point.x >= x - margin && point.x <= x + w + margin && point.y >= y - margin && point.y <= y + h + margin

// 押した面の足元。面そのものを目的地にすると、壁の向こう側の方が近いことがあるので、体の半径だけ手前にする。
// 見えるのは +x と +y の面で、上面を押したときもどちらかにする
function footOfWall(world: World, { x, y, w, h }: Rect, point: Point): Point {
    const onSide = Math.abs(point.x - x - w) < FACE_TOLERANCE
    const onEnd = Math.abs(point.y - y - h) < FACE_TOLERANCE
    const foot = (away: number, along: number): Point =>
        onSide || (w < h && !onEnd)
            ? { x: x + w + BODY_RADIUS + away, y: point.y + along }
            : { x: point.x + along, y: y + h + BODY_RADIUS + away }
    // 足元がふさがっているときは、壁の反対側へ回り込まないように、面から離れた空いている所にする。
    // 横へずらすと別の部屋に入ることがあるので、正面に無いときだけにする
    for (const along of [0, -BODY_RADIUS, BODY_RADIUS]) {
        for (let away = 0; away <= FOOT_SEARCH.limit; away += FOOT_SEARCH.step) {
            if (!isBlocked(world, foot(away, along))) return foot(away, along)
        }
    }
    return foot(0, 0)
}

export function press(world: World, props: readonly Prop[], walker: Walker, point: Point): Walker {
    const prop = props.find(({ rect }) => within(rect, point, PROP_MARGIN))
    const wall = world.walls.find(({ rect }) => within(rect, point, FACE_TOLERANCE))
    const to = prop ? prop.stand : wall ? footOfWall(world, wall.rect, point) : point
    const path = findPath(world, walker.position, to)
    const end = path.at(-1) ?? walker.position
    return { ...walker, path, goal: prop && same(end, prop.stand) ? prop : null }
}

export const swingOf = ({ walked }: Walker): number => Math.sin(walked / SWING.length) * SWING.angle

export function follow(camera: Point, to: Point, elapsed: number): Point {
    const ratio = Math.min(1, Math.min(elapsed, MAX_SECONDS) * CAMERA_RATE)
    const next = { x: camera.x + (to.x - camera.x) * ratio, y: camera.y + (to.y - camera.y) * ratio }
    return Math.hypot(to.x - next.x, to.y - next.y) < CAMERA_SNAP ? to : next
}
