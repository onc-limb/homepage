// 山荘の 1 つの階の形を箱の一覧にする純粋関数だけを置くモジュール。描くライブラリを替えても使えるようにする。
// 座標は layout.ts の傾ける前のもの。高さは床の上面を 0 とする。

import { findFloor, type FloorMaterial } from "../building/floors"
import type { FloorLayout, Point, Rect } from "../building/layout"
import type { Prop } from "./props"
import type { World } from "./world"

export type ColorToken = `--ds-${string}` // docs/design-system.md の色の表の名前

type Jointed = { color: ColorToken; pattern: "planks" | "logs"; jointColor: ColorToken }
type Surface = { color: ColorToken; pattern: "plain" } | Jointed

export type Box = { rect: Rect; bottom: number; height: number } & Surface

export interface Label {
    text: string
    position: Point
}

export interface PropLabel extends Label {
    altitude: number
}

// 脚は歩くときに振るので、ほかと分ける
export interface Climber {
    legs: readonly [left: Box, right: Box]
    body: readonly Box[]
}

export interface Model {
    boxes: readonly Box[] // 動かない箱
    climber: Climber // 足元の中心が原点で、+y を向く
    labels: readonly Label[] // 部屋の札
    propLabels: readonly PropLabel[]
    lowWalls: readonly Box[] // boxes のうち、一人称では描かないもの
    highWalls: readonly Box[] // 一人称だけで描く壁
    ceiling: readonly Box[] // 一人称だけで描く天井と梁。押しても何も起きない
    insidePropLabels: readonly PropLabel[] // propLabels と同じ順
}

const FAR_WALL_HEIGHT = 66
const WALL_HEIGHT = 14
const DOOR_HEIGHT = 66
const FULL_HEIGHT = 88 // 一人称の壁の高さ
const CEILING_THICKNESS = 2
// 一人称では階段の上を開け、上の階へ続いて見えるように囲う
const STAIRWELL = { height: 148, wall: 3 }
const BEAM = { first: 60, every: 120, size: 6 }
const INSIDE_ROOM_LABEL = { altitude: 75, away: 5 } // 扉の上の壁の面より少し手前
const INSIDE_PROP_LABEL = { toStand: 0.3, maxAltitude: 70, fromStairsEdge: 10 }
const STAIR_STEPS = 11
const STEP_HEIGHT = 7
// 段が両脇の壁の中に入ると、2 段目の上面が壁の上面と同じ高さで重なってちらつく
const STAIR_INSET = 3
const FOUNDATION_MARGIN = 8
const FOUNDATION_HEIGHT = 13
// 土台の上面がデッキの上面より下に隠れるように、DECK_DROP より厚くする
const SLAB_THICKNESS = 5
const CORRIDOR_RISE = 0.5
const DECK_DROP = 4
// 閉じた扉は外壁と同じ厚みの所にあるので、少し大きくして面の重なりを避ける
const DOOR_MARGIN = 1
const HANDLE = { size: 4, bottom: 30, inset: 4, protrusion: 2 }

const MATERIALS: Record<FloorMaterial, { floor: Jointed; wall: Surface }> = {
    wood: {
        floor: { color: "--ds-map-wood", pattern: "planks", jointColor: "--ds-map-wood-joint" },
        wall: { color: "--ds-map-wood-wall", pattern: "logs", jointColor: "--ds-map-wood-shade" },
    },
    stone: {
        floor: { color: "--ds-map-stone", pattern: "planks", jointColor: "--ds-map-stone-joint" },
        wall: { color: "--ds-map-stone-wall", pattern: "logs", jointColor: "--ds-map-stone-shade" },
    },
    deck: {
        floor: { color: "--ds-map-deck", pattern: "planks", jointColor: "--ds-map-deck-joint" },
        wall: { color: "--ds-map-deck-joint", pattern: "plain" },
    },
}

export const plain = (color: ColorToken): Surface => ({ color, pattern: "plain" })

export const box = ({ x, y, w, h }: Rect, bottom: number, height: number, surface: Surface): Box => ({
    rect: { x, y, w, h },
    bottom,
    height,
    ...surface,
})

const grow = ({ x, y, w, h }: Rect, by: number): Rect => ({ x: x - by, y: y - by, w: w + by * 2, h: h + by * 2 })

const CLIMBER: Climber = {
    legs: [
        box({ x: -6, y: -3, w: 5, h: 6 }, 0, 16, plain("--ds-map-wood-shade")), // 左足
        box({ x: 1, y: -3, w: 5, h: 6 }, 0, 16, plain("--ds-map-wood-shade")), // 右足
    ],
    body: [
        box({ x: -7, y: -4.5, w: 14, h: 9 }, 15, 16, plain("--ds-link")), // 胴
        box({ x: -6, y: -11, w: 12, h: 7 }, 16, 17, plain("--ds-accent")), // リュック
        box({ x: -5.5, y: -5, w: 11, h: 10 }, 32, 10, plain("--ds-map-skin")), // 頭
        box({ x: -6.5, y: -6, w: 13, h: 12 }, 40, 5, plain("--ds-prompt")), // 帽子
        box({ x: -5, y: 5, w: 10, h: 4 }, 40, 1.5, plain("--ds-prompt")), // 帽子のつば
    ],
}

const copy = (part: Box): Box => ({ ...part, rect: { ...part.rect } })

function walls({ floor, corridor, stairs }: FloorLayout, world: World): Box[] {
    const { material } = findFloor(floor)
    const { wall } = MATERIALS[material]
    const boxes = world.walls.map(({ rect, isFarOuterWall }) =>
        // 屋上は建物の縁だけなので、奥も高くしない
        box(rect, 0, isFarOuterWall && material !== "deck" ? FAR_WALL_HEIGHT : WALL_HEIGHT, wall)
    )
    // 階段の横の仕切りは廊下の線で終わり、廊下側の壁との間の角が欠けるので埋める
    const corners = world.walls
        .filter(({ rect }) => rect.x + rect.w / 2 === stairs.x && rect.y + rect.h === corridor.y)
        .map(({ rect }) => box({ x: rect.x, y: corridor.y - rect.w / 2, w: rect.w, h: rect.w }, 0, WALL_HEIGHT, wall))
    return [...boxes, ...corners]
}

// 廊下の側から奥へ高くなる
function steps({ floor, stairs }: FloorLayout): Box[] {
    const { color, jointColor } = MATERIALS[findFloor(floor).material].floor
    const colors = [color, jointColor]
    const depth = stairs.h / STAIR_STEPS
    return Array.from({ length: STAIR_STEPS }, (_, i) => {
        const rect = {
            x: stairs.x + STAIR_INSET,
            y: stairs.y + depth * (STAIR_STEPS - 1 - i),
            w: stairs.w - STAIR_INSET * 2,
            h: depth,
        }
        return box(rect, 0, STEP_HEIGHT * (i + 1), plain(colors[i % colors.length]))
    })
}

// 扉を厚み方向に貫く 1 つの箱にして内外から見えるようにする。外から見て右端に寄せる
function handleRect({ x, y, w, h }: Rect): Rect {
    const { size, inset, protrusion } = HANDLE
    return w > h
        ? { x: x + w - inset - size, y: y - protrusion, w: size, h: h + protrusion * 2 }
        : { x: x - protrusion, y: y + inset, w: w + protrusion * 2, h: size }
}

function closedDoors({ ground, rooms }: FloorLayout): Box[] {
    const doors = [
        ...(ground ? [ground.entrance, ground.exit] : []),
        ...rooms.flatMap(({ outsideDoor }) => (outsideDoor ? [outsideDoor] : [])),
    ]
    return doors.flatMap((door) => {
        const leaf = grow(door, DOOR_MARGIN)
        return [
            box(leaf, 0, DOOR_HEIGHT, plain("--ds-map-wood-shade")),
            box(handleRect(leaf), HANDLE.bottom, HANDLE.size, plain("--ds-accent")),
        ]
    })
}

function outdoors({ ground }: FloorLayout): Box[] {
    if (!ground) return []
    const bottom = -DECK_DROP - SLAB_THICKNESS
    return [ground.deck, ground.entranceStep].map((rect) => box(rect, bottom, SLAB_THICKNESS, MATERIALS.deck.floor))
}

// 屋上には天井も高い壁も無い
function inside({ floor, building, stairs }: FloorLayout, world: World, low: readonly Box[]): Pick<Model, "lowWalls" | "highWalls" | "ceiling"> {
    const { material } = findFloor(floor)
    if (material === "deck") return { lowWalls: [], highWalls: [], ceiling: [] }
    const { wall } = MATERIALS[material]
    const beams = Array.from({ length: Math.ceil((building.w - BEAM.first) / BEAM.every) }, (_, i) => {
        const x = building.x + BEAM.first + BEAM.every * i
        const y = x < stairs.x + stairs.w && x + BEAM.size > stairs.x ? stairs.y + stairs.h : building.y
        const rect = { x, y, w: BEAM.size, h: building.y + building.h - y }
        return box(rect, FULL_HEIGHT - BEAM.size, BEAM.size, plain(wall.color))
    })
    // 階段は右奥の角にあるので、天井は階段の左と手前の 2 枚で足りる
    const front = stairs.y + stairs.h
    const slabs = [
        { ...building, w: stairs.x - building.x },
        { x: stairs.x, y: front, w: building.x + building.w - stairs.x, h: building.y + building.h - front },
    ]
    // 天井板と面が重ならないように、階段の内側の縁に立てる
    const { x, y, w, h } = stairs
    const t = STAIRWELL.wall
    const sides = [
        { x, y, w, h: t },
        { x, y: front - t, w, h: t },
        { x, y: y + t, w: t, h: h - t * 2 },
        { x: x + w - t, y: y + t, w: t, h: h - t * 2 },
    ]
    const top = plain("jointColor" in wall ? wall.jointColor : wall.color)
    return {
        lowWalls: low,
        highWalls: [
            ...low.map(({ rect }) => box(rect, 0, FULL_HEIGHT, wall)),
            ...world.doors.map((door) => box(door, DOOR_HEIGHT, FULL_HEIGHT - DOOR_HEIGHT, wall)),
        ],
        ceiling: [
            ...slabs.map((rect) => box(rect, FULL_HEIGHT, CEILING_THICKNESS, top)),
            ...beams,
            ...sides.map((rect) => box(rect, FULL_HEIGHT, STAIRWELL.height - FULL_HEIGHT, wall)),
            box(stairs, STAIRWELL.height, CEILING_THICKNESS, top),
        ],
    }
}

// 一人称では、物に隠れないように立つ側へ寄せる
function insidePropLabel(label: PropLabel, { kind, rect: { x, y, w, h }, stand }: Prop): PropLabel {
    const { toStand, maxAltitude, fromStairsEdge } = INSIDE_PROP_LABEL
    const center = { x: x + w / 2, y: y + h / 2 }
    const position =
        kind === "stairs"
            ? { x: center.x, y: y + h - fromStairsEdge }
            : { x: center.x + (stand.x - center.x) * toStand, y: center.y + (stand.y - center.y) * toStand }
    return { text: label.text, position, altitude: Math.min(maxAltitude, label.altitude) }
}

// 一人称の部屋の札は、扉の上の壁の、目のある側に出す
export function insideRoomLabel({ text, position: { x, y } }: Label, eye: Point): PropLabel {
    const { altitude, away } = INSIDE_ROOM_LABEL
    return { text, position: { x, y: eye.y < y ? y - away : y + away }, altitude }
}

// items は shapes.ts が作る調べる物と家具。model.ts から読むと循環するので、呼ぶ側が渡す
export function buildModel(
    layout: FloorLayout,
    world: World,
    items: Pick<Model, "boxes" | "propLabels"> & { props: readonly Prop[] } = { props: [], boxes: [], propLabels: [] }
): Model {
    const { building, corridor, rooms } = layout
    const { floor } = MATERIALS[findFloor(layout.floor).material]
    const low = walls(layout, world)
    return {
        boxes: [
            box(building, -SLAB_THICKNESS, SLAB_THICKNESS, floor),
            box(grow(building, FOUNDATION_MARGIN), -SLAB_THICKNESS - FOUNDATION_HEIGHT, FOUNDATION_HEIGHT, plain("--ds-map-slab")),
            box(corridor, 0, CORRIDOR_RISE, plain("--ds-map-corridor")),
            ...low,
            ...steps(layout),
            ...closedDoors(layout),
            ...outdoors(layout),
            ...items.boxes,
        ],
        climber: { legs: [copy(CLIMBER.legs[0]), copy(CLIMBER.legs[1])], body: CLIMBER.body.map(copy) },
        labels: rooms.map(({ name, door }) => ({ text: name, position: { x: door.x + door.w / 2, y: door.y + door.h / 2 } })),
        propLabels: items.propLabels,
        ...inside(layout, world, low),
        insidePropLabels: items.propLabels.map((label, i) => insidePropLabel(label, items.props[i])),
    }
}
