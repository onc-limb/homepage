// 部屋の大きさに合わせて置く家具（種類・場所・向き）を決める純粋関数だけを置くモジュール。
// 座標は layout.ts の傾ける前のもの。

import type { FloorId } from "../building/floors"
import type { FloorLayout, Rect, RoomLayout } from "../building/layout"
import type { Prop } from "./props"

export type FurnitureKind =
    | "rug" | "runner" | "mat" | "sofa" | "armchair" | "low-table" | "big-table" | "bench" | "stool" | "chair"
    | "fireplace" | "firewood" | "pot" | "tool-shelf" | "practice-wall" | "coat-rack" | "crate" | "barrel"
    | "low-shelf" | "lamp"

export type Facing = "back" | "front" | "left" | "right"

export interface Furniture {
    kind: FurnitureKind
    rect: Rect
    facing: Facing
    passable: boolean
}

// x, y は置く範囲の左上から
type Part = [kind: FurnitureKind, x: number, y: number, w: number, h: number, facing?: Facing]

const PASSABLE: readonly FurnitureKind[] = ["rug", "runner", "mat", "lamp"]
const WALL_FACE = 3 // 壁の線から、壁の内側の面まで
const DOOR_CLEARANCE = 24
const STAND_CLEARANCE = 20
const PATH_WIDTH = 24 // この幅があれば、経路の格子の線が必ず 1 本は通れる
const NARROW_WIDTH = 80
const SECTION_WIDTH = 180
const SECTION_GAP = 24 // 隣の区切りの家具とくっつかず、間を歩ける
const RUG = { w: 130, h: 92 }
const SPOTS = [0, 1, 0.5, 0.25, 0.75]

const pots = (...corners: [x: number, y: number][]): Part[] => corners.map(([x, y]) => ["pot", x, y, 18, 18])

// 1F は試作で見た目を確かめた値。受付の低い棚は出口の前を空けるために x 320 から 240 へ、
// 廊下の灯りは壁に食い込まないように y 57 から 52 へ動かした
const HAND_MADE: Partial<Record<string, { width: number; parts: Part[] }>> = {
    profile: {
        width: 640,
        parts: [
            ["rug", 34, 82, 130, 92],
            ["fireplace", 3, 96, 24, 64, "right"],
            ["firewood", 3, 168, 18, 34, "right"],
            ["sofa", 134, 94, 26, 68, "left"],
            ["armchair", 74, 170, 28, 26, "back"],
            ["low-table", 78, 112, 28, 32],
            ...pots([6, 6], [206, 196], [390, 200]),
            ["low-shelf", 228, 3, 46, 16],
            ["rug", 268, 72, 104, 78],
            ["chair", 311, 72, 18, 15],
            ["rug", 408, 92, 134, 96],
            ["big-table", 430, 118, 90, 40],
            ["bench", 434, 102, 82, 10],
            ["bench", 434, 164, 82, 10],
            ["mat", 552, 14, 80, 56],
            ["practice-wall", 552, 3, 80, 9],
            ["crate", 606, 100, 28, 28],
            ["crate", 612, 134, 22, 22],
            ["barrel", 614, 196, 20, 20],
        ],
    },
    contact: {
        width: 760,
        parts: [
            ["rug", 48, 62, 170, 116],
            ["sofa", 54, 86, 26, 70, "right"],
            ["sofa", 100, 58, 76, 26],
            ["low-table", 112, 104, 46, 30],
            ["armchair", 184, 106, 26, 28, "left"],
            ...pots([8, 8], [456, 104], [734, 200]),
            ["coat-rack", 236, 5, 52, 10],
            ["crate", 8, 190, 28, 28],
            ["crate", 40, 198, 20, 20],
            ["barrel", 66, 200, 18, 18],
            ["rug", 300, 60, 160, 90],
            ["chair", 371, 132, 18, 15, "back"],
            ["low-shelf", 240, 208, 120, 16, "back"],
            ["rug", 534, 66, 152, 118],
            ["big-table", 564, 98, 92, 48],
            ["stool", 584, 78, 14, 14],
            ["stool", 584, 152, 14, 14],
            ["stool", 624, 78, 14, 14],
            ["stool", 624, 152, 14, 14],
            ["bench", 742, 60, 12, 100, "left"],
            ["tool-shelf", 480, 4, 70, 16],
            ["firewood", 490, 206, 70, 18, "back"],
        ],
    },
}

const CORRIDOR: Part[] = [
    ["runner", 24, 17, 706, 26],
    ...[90, 200, 440, 620].map((x): Part => ["lamp", x, 52, 5, 5]),
]
// ほかの階の廊下は扉が多く、ベンチや鉢を置くと通りにくい
const CORRIDOR_1F: Part[] = [
    ["bench", 448, 46, 60, 10, "back"],
    ["pot", 6, 5, 16, 16],
]

const POT: Part[] = [["pot", 0, 0, 18, 18]]
const BARREL: Part[] = [["barrel", 0, 0, 18, 18]]
const SIDE_SHELF: Part[] = [["low-shelf", 0, 0, 14, 30, "right"]]
const DESK: Part[] = [["low-table", 0, 0, 28, 32], ["chair", 5, 36, 18, 15, "back"]]
const STORE: Part[] = [["crate", 0, 0, 28, 28], ["barrel", 5, 32, 18, 18]]
const WORK_TABLE: Part[] = [["big-table", 0, 0, 40, 90], ["stool", 46, 18, 14, 14], ["stool", 46, 58, 14, 14]]
const TOOLS: Part[] = [["tool-shelf", 0, 0, 66, 16], ["crate", 0, 22, 28, 28], ["barrel", 34, 22, 18, 18]]
const STOCK: Part[] = [["low-shelf", 0, 0, 14, 30, "right"], ["crate", 20, 0, 22, 22], ["stool", 48, 0, 14, 14]]
const TALK: Part[] = [["sofa", 0, 0, 26, 68, "right"], ["low-table", 32, 18, 28, 32]]
const READING: Part[] = [["armchair", 0, 0, 28, 26], ["low-shelf", 34, 0, 14, 30, "right"], ["pot", 0, 32, 18, 18]]
const TERRACE_BENCH: Part[] = [["pot", 0, 0, 18, 18], ["bench", 22, 2, 60, 10], ["pot", 86, 0, 18, 18]]
const TERRACE_TABLE: Part[] = [["chair", 0, 7, 15, 18, "right"], ["low-table", 21, 0, 28, 32], ["chair", 55, 7, 15, 18, "left"]]

type Themed = { narrow: Part[][]; medium: Part[][]; wide: Part[][] }

const STUDY: Themed = { narrow: [POT, SIDE_SHELF], medium: [DESK, POT], wide: [WORK_TABLE, TALK, READING] }

const THEMES: Record<FloorId, Themed> = {
    b1: { narrow: [BARREL, POT, SIDE_SHELF], medium: [STORE, DESK, BARREL], wide: [STORE, TOOLS, STOCK] },
    "1f": STUDY, // 部屋の幅が手で決めた配置と違うときだけ使う
    "2f": STUDY,
    "3f": { ...STUDY, wide: [WORK_TABLE, TOOLS, STOCK] },
    rf: { ...STUDY, wide: [TERRACE_BENCH, TERRACE_TABLE] },
}

const toFurniture = (origin: Rect, [kind, x, y, w, h, facing = "front"]: Part): Furniture => ({
    kind,
    rect: { x: origin.x + x, y: origin.y + y, w, h },
    facing,
    passable: PASSABLE.includes(kind),
})

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const grow = ({ x, y, w, h }: Rect, by: number): Rect => ({ x: x - by, y: y - by, w: w + by * 2, h: h + by * 2 })

// 扉から調べる物まで歩ける通路
function pathsOf({ rect, row, door }: RoomLayout, props: readonly Prop[]): Rect[] {
    const { x, y, w, h } = rect
    // 奥の列の本棚は奥の壁の真ん中。狭い部屋でも左に家具の幅が残るように、通路は右に寄せる
    if (row === "back") return [{ x: x + w / 2 - 3, y: y + 17, w: PATH_WIDTH, h: h - 20 }]

    const board = props.find((prop) => prop.kind === "board" && overlaps(prop.rect, rect))
    if (board) return [{ x: door.x, y, w: door.w, h: board.rect.y - y }, grow(board.rect, PATH_WIDTH)]

    // 手前の列の本棚は左の壁
    return [
        { x: x + 17, y: y + WALL_FACE, w: 26, h: 122 },
        { x: x + 17, y: y + WALL_FACE, w: door.x + door.w - x - 17, h: 26 },
    ]
}

function keepOutOf(layout: FloorLayout, room: RoomLayout, props: readonly Prop[]): Rect[] {
    const { door, outsideDoor } = room
    const closedDoors = [outsideDoor, layout.ground?.exit].flatMap((closed) =>
        closed ? [{ ...closed, y: closed.y - DOOR_CLEARANCE, h: closed.h + DOOR_CLEARANCE }] : []
    )
    return [
        ...props.map(({ rect }) => rect),
        ...props.map(({ stand }) => grow({ ...stand, w: 0, h: 0 }, STAND_CLEARANCE)),
        layout.stairs,
        { ...door, y: door.y - DOOR_CLEARANCE, h: door.h + DOOR_CLEARANCE * 2 },
        ...closedDoors,
        ...pathsOf(room, props),
    ]
}

const MIRROR: Record<Facing, Facing> = { left: "right", right: "left", back: "back", front: "front" }

// 右に寄せるときは、背が右の壁に付くように左右を裏返す
const mirrored = (group: Part[], width: number): Part[] =>
    group.map(([kind, x, y, w, h, facing = "front"]) => [kind, width - x - w, y, w, h, MIRROR[facing]])

// 範囲の中の決まった位置を順に試し、組の全部が空いている最初の場所に置く。無ければ置かない
function placeGroup(area: Rect, group: Part[], keepOut: readonly Rect[], fromRight: boolean): Furniture[] {
    const width = Math.max(...group.map(([, x, , w]) => x + w))
    const height = Math.max(...group.map(([, , y, , h]) => y + h))
    if (width > area.w || height > area.h) return []

    for (const spot of SPOTS) {
        const fx = fromRight ? 1 - spot : spot
        const parts = fx > 0.5 ? mirrored(group, width) : group
        for (const fy of SPOTS) {
            const origin = { ...area, x: area.x + (area.w - width) * fx, y: area.y + (area.h - height) * fy }
            const items = parts.map((part) => toFurniture(origin, part))
            if (items.every(({ rect }) => !keepOut.some((other) => overlaps(rect, other)))) return items
        }
    }
    return []
}

// 広い部屋は 180 ごとに区切る。余りが 90 未満なら最後の区切りに含める
function sectionsOf({ x, y, w, h }: Rect): Rect[] {
    const count = Math.max(1, Math.round(w / SECTION_WIDTH))
    const left = x + WALL_FACE
    const right = x + w - WALL_FACE
    return Array.from({ length: count }, (_, i) => {
        const from = i === 0 ? left : x + SECTION_WIDTH * i + SECTION_GAP / 2
        const to = i === count - 1 ? right : x + SECTION_WIDTH * (i + 1) - SECTION_GAP / 2
        return { x: from, y: y + WALL_FACE, w: to - from, h: h - WALL_FACE * 2 }
    })
}

function furnishRoom(layout: FloorLayout, room: RoomLayout, props: readonly Prop[]): Furniture[] {
    const theme = THEMES[layout.floor]
    const { w } = room.rect
    const groups = w <= NARROW_WIDTH ? theme.narrow : w <= SECTION_WIDTH ? theme.medium : theme.wide
    const keepOut = keepOutOf(layout, room, props)

    return sectionsOf(room.rect).flatMap((area, section) => {
        const rugWidth = Math.min(RUG.w, area.w)
        const rug = toFurniture(area, ["rug", (area.w - rugWidth) / 2, (area.h - RUG.h) / 2, rugWidth, RUG.h])
        const items = [rug]
        // 隣の区切りと同じ並びにならないように、始める組をずらす
        const start = (layout.rooms.indexOf(room) + section) % groups.length
        for (const group of [...groups.slice(start), ...groups.slice(0, start)]) {
            // 片側に寄らないように、組を 1 つおきに右から試す
            const placed = placeGroup(area, group, keepOut, groups.indexOf(group) % 2 === 1)
            items.push(...placed)
            keepOut.push(...placed.map(({ rect }) => rect))
        }
        return items
    })
}

export function buildFurniture(layout: FloorLayout, props: readonly Prop[]): Furniture[] {
    const rooms = layout.rooms.flatMap((room) => {
        const handMade = layout.floor === "1f" && room.group ? HAND_MADE[room.group] : undefined
        if (handMade?.width !== room.rect.w) return furnishRoom(layout, room, props)
        return handMade.parts.map((part) => toFurniture(room.rect, part))
    })
    const corridor = layout.floor === "1f" ? [...CORRIDOR, ...CORRIDOR_1F] : CORRIDOR

    // 灯りは扉の前に立てない
    const clearOfDoors = ({ kind, rect }: Furniture): boolean =>
        kind !== "lamp" || !layout.rooms.some(({ door }) => overlaps(rect, grow(door, WALL_FACE)))

    return [...rooms, ...corridor.map((part) => toFurniture(layout.corridor, part)).filter(clearOfDoors)]
}
