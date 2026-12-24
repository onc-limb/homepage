// 山荘のどこを歩けるかを決める純粋関数だけを置くモジュール。描き方を変えてもここは変えずに済むようにする。
// 座標は layout.ts の傾ける前のもの。向きは、同じ座標での長さ 1 のベクトルで表す（移動量に変換なしで使える）。

import type { FloorLayout, Point, Rect, RoomLayout } from "../building/layout"

export interface Wall {
    rect: Rect
    isFarOuterWall: boolean // 斜め上から見て奥になる外壁（x = 0 と y = 0）
}

export interface World {
    building: Rect
    walls: Wall[]
    doors: Rect[] // 通れる扉だけ
    obstacles: Rect[] // 階段と、外から渡された物
    start: { position: Point; facing: Point }
}

const WALL_THICKNESS = 6
export const CHARACTER_RADIUS = 8
const COLLISION_STEP = 3
const PATH_CELL = 8
// 閉じた入口の扉は手前に立つので、近いと登山者が隠れる
const ENTRANCE_GAP = 40

const HALF_WALL = WALL_THICKNESS / 2
// 道は壁にちょうど接して通ることがあり、小刻みに進んだときの丸め誤差でそこをふさがないようにする
const ROUNDING_ALLOWANCE = 1e-6
const NEIGHBORS: Point[] = [
    { x: PATH_CELL, y: 0 },
    { x: -PATH_CELL, y: 0 },
    { x: 0, y: PATH_CELL },
    { x: 0, y: -PATH_CELL },
]

// 角にすき間ができないように、両端も壁の厚さの半分だけ延ばす
function outerWalls({ x, y, w, h }: Rect): Wall[] {
    const across = (lineY: number): Rect => ({ x: x - HALF_WALL, y: lineY - HALF_WALL, w: w + WALL_THICKNESS, h: WALL_THICKNESS })
    const along = (lineX: number): Rect => ({ x: lineX - HALF_WALL, y: y - HALF_WALL, w: WALL_THICKNESS, h: h + WALL_THICKNESS })
    return [
        { rect: across(y), isFarOuterWall: true },
        { rect: along(x), isFarOuterWall: true },
        { rect: across(y + h), isFarOuterWall: false },
        { rect: along(x + w), isFarOuterWall: false },
    ]
}

function roomWalls({ rect, door, row }: RoomLayout, { building, corridor }: FloorLayout): Wall[] {
    const lineY = row === "back" ? corridor.y : corridor.y + corridor.h
    const piece = (from: number, to: number): Rect => ({ x: from, y: lineY - HALF_WALL, w: to - from, h: WALL_THICKNESS })
    const right = rect.x + rect.w
    const rects = [piece(rect.x, door.x), piece(door.x + door.w, right)].filter(({ w }) => w > 0)
    // 部屋はすき間なく並ぶので、仕切りは右側だけで足りる。建物の右端は外壁がある
    if (right < building.x + building.w) rects.push({ x: right - HALF_WALL, y: rect.y, w: WALL_THICKNESS, h: rect.h })
    return rects.map((wall) => ({ rect: wall, isFarOuterWall: false }))
}

function startOf({ ground, corridor, stairs }: FloorLayout): World["start"] {
    const y = corridor.y + corridor.h / 2
    if (ground) return { position: { x: ground.entrance.x - ENTRANCE_GAP, y }, facing: { x: -1, y: 0 } }
    return { position: { x: stairs.x + stairs.w / 2, y }, facing: { x: -1, y: 0 } }
}

export function buildWorld(layout: FloorLayout, obstacles: readonly Rect[] = []): World {
    // 屋上は壁を立てないので、扉で空ける所もない
    const indoorRooms = layout.floor === "rf" ? [] : layout.rooms
    return {
        building: { ...layout.building },
        walls: [...outerWalls(layout.building), ...indoorRooms.flatMap((room) => roomWalls(room, layout))],
        doors: indoorRooms.map((room) => ({ ...room.door })),
        obstacles: [layout.stairs, ...obstacles].map((rect) => ({ ...rect })),
        start: startOf(layout),
    }
}

const touches = (rect: Rect, { x, y }: Point): boolean =>
    Math.hypot(Math.max(rect.x - x, 0, x - rect.x - rect.w), Math.max(rect.y - y, 0, y - rect.y - rect.h)) <
    CHARACTER_RADIUS - ROUNDING_ALLOWANCE

export function isBlocked(world: World, point: Point): boolean {
    return world.walls.some((wall) => touches(wall.rect, point)) || world.obstacles.some((rect) => touches(rect, point))
}

const stepsFor = (delta: Point): number => Math.ceil(Math.hypot(delta.x, delta.y) / COLLISION_STEP)

export function move(world: World, from: Point, delta: Point): Point {
    const steps = stepsFor(delta)
    // 丸め誤差をためないように、足し込まずに進んだ歩数から毎回計算する
    const at = (nx: number, ny: number): Point => ({
        x: from.x + delta.x * (nx / steps),
        y: from.y + delta.y * (ny / steps),
    })
    let position = { ...from }
    let nx = 0
    let ny = 0
    while (nx < steps || ny < steps) {
        // 両方で進めないときは片方だけ進めて、壁に沿って滑る
        const next = [
            [nx + 1, ny + 1],
            [nx + 1, ny],
            [nx, ny + 1],
        ].find(([i, j]) => i <= steps && j <= steps && !isBlocked(world, at(i, j)))
        if (!next) break
        ;[nx, ny] = next
        position = at(nx, ny)
    }
    return position
}

// move は角を回り込んで終点に着くことがあるので、見通しは直線上の点だけで確かめる
// 手が届くかの判定（props.ts）も同じ見通しを使うので公開する
export function isClear(world: World, from: Point, to: Point): boolean {
    const delta = { x: to.x - from.x, y: to.y - from.y }
    const steps = stepsFor(delta)
    return Array.from({ length: steps }, (_, i) => (i + 1) / steps).every(
        (ratio) => !isBlocked(world, { x: from.x + delta.x * ratio, y: from.y + delta.y * ratio })
    )
}

interface Node {
    point: Point
    previous: Node | null
}

// 値を挟む格子の線。線の上の値なら 1 本
function gridLines(value: number, origin: number): number[] {
    const offset = (value - origin) / PATH_CELL
    return [...new Set([Math.floor(offset), Math.ceil(offset)])].map((n) => origin + n * PATH_CELL)
}

// from から歩いて着ける格子点を、近い順に返す
function reachableNodes(world: World, from: Point): Node[] {
    const { x, y, w, h } = world.building
    const nodes: Node[] = gridLines(from.x, x)
        .flatMap((gx) => gridLines(from.y, y).map((gy) => ({ x: gx, y: gy })))
        .filter((point) => isClear(world, from, point))
        .map((point) => ({ point, previous: null }))
    const seen = new Set(nodes.map(({ point }) => `${point.x},${point.y}`))
    // 走査しながら末尾に足すことで、幅優先の順になる
    for (const node of nodes) {
        for (const offset of NEIGHBORS) {
            const point = { x: node.point.x + offset.x, y: node.point.y + offset.y }
            const key = `${point.x},${point.y}`
            // 建物の外から呼ばれても探索が終わるように、格子は建物の中に限る
            const inside = point.x >= x && point.x <= x + w && point.y >= y && point.y <= y + h
            if (!inside || seen.has(key) || !isClear(world, node.point, point)) continue
            seen.add(key)
            nodes.push({ point, previous: node })
        }
    }
    return nodes
}

const pointsTo = (node: Node): Point[] => [...(node.previous ? pointsTo(node.previous) : []), node.point]

// 見通せる間は途中の点を飛ばし、曲がり角だけを残す
function corners(world: World, from: Point, points: Point[]): Point[] {
    const kept: Point[] = []
    let anchor = from
    points.forEach((point, i) => {
        const next = points[i + 1]
        if (next && isClear(world, anchor, next)) return
        kept.push(point)
        anchor = point
    })
    return kept
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

// from を含まない曲がり角の点の列を返す。それ以上近づけないときは空
export function findPath(world: World, from: Point, to: Point): Point[] {
    if (from.x === to.x && from.y === to.y) return []
    if (isClear(world, from, to)) return [{ ...to }]

    const nodes = reachableNodes(world, from)
    const goal = nodes.find(
        ({ point }) =>
            Math.abs(point.x - to.x) < PATH_CELL && Math.abs(point.y - to.y) < PATH_CELL && isClear(world, point, to)
    )
    if (goal) return corners(world, from, [...pointsTo(goal), { ...to }])

    if (nodes.length === 0) return []
    const closest = nodes.reduce((best, node) => (distance(node.point, to) < distance(best.point, to) ? node : best))
    // 今の位置のほうが近いときに、目的地から離れる向きへ歩かせない
    if (distance(from, to) <= distance(closest.point, to)) return []
    return corners(world, from, pointsTo(closest))
}
