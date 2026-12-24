// 調べる物と家具を箱の一覧にする純粋関数だけを置くモジュール。
// 座標は layout.ts の傾ける前のもの。高さは床の上面を 0 とする。

import type { Rect } from "../building/layout"
import type { Facing, Furniture, FurnitureKind } from "./furniture"
import { box, plain, type Box, type ColorToken, type PropLabel } from "./model"
import type { Prop, PropKind } from "./props"

// 背を基準にした置き場所。a は背に沿った位置、o は背からの距離、l は背に沿った長さ、d は奥行
interface Frame {
    length: number
    depth: number
    part: (a: number, o: number, l: number, d: number, bottom: number, height: number, color: ColorToken) => Box
}

// facing は正面の向きで、背はその反対側
function frameOf({ x, y, w, h }: Rect, facing: Facing): Frame {
    const sideways = facing === "left" || facing === "right"
    const rectOf = (a: number, o: number, l: number, d: number): Rect => {
        if (facing === "front") return { x: x + a, y: y + o, w: l, h: d }
        if (facing === "back") return { x: x + a, y: y + h - o - d, w: l, h: d }
        if (facing === "right") return { x: x + o, y: y + a, w: d, h: l }
        return { x: x + w - o - d, y: y + a, w: d, h: l }
    }
    return {
        length: sideways ? h : w,
        depth: sideways ? w : h,
        part: (a, o, l, d, bottom, height, color) => box(rectOf(a, o, l, d), bottom, height, plain(color)),
    }
}

// 置く場所の全体。grow が正なら外へ広げ、負なら内へ縮める
const slab = ({ length, depth, part }: Frame, bottom: number, height: number, color: ColorToken, grow = 0): Box =>
    part(-grow, -grow, length + grow * 2, depth + grow * 2, bottom, height, color)

const legs = ({ length, depth, part }: Frame, size: number, height: number): Box[] =>
    [0, length - size].flatMap((a) => [0, depth - size].map((o) => part(a, o, size, size, 0, height, "--ds-map-wood-shade")))

const range = (count: number): number[] => Array.from({ length: count }, (_, i) => i)

const BOOK_COLORS: ColorToken[] = ["--ds-accent", "--ds-link", "--ds-prompt", "--ds-surface", "--ds-map-tree-2"]
const GOODS_COLORS: ColorToken[] = ["--ds-map-cushion", "--ds-link", "--ds-map-rug", "--ds-map-tree-2", "--ds-map-cream"]
const COAT_COLORS: ColorToken[] = ["--ds-link", "--ds-map-rug", "--ds-map-sofa"]
// クライミングの練習壁の石: 壁に沿った位置、高さ、色
const HOLDS: [a: number, up: number, color: ColorToken][] = [
    [8, 8, "--ds-map-rug"], [24, 12, "--ds-link"], [44, 7, "--ds-map-tree-2"], [64, 12, "--ds-map-cushion"],
    [14, 24, "--ds-map-cushion"], [34, 22, "--ds-map-rug"], [56, 26, "--ds-link"], [70, 30, "--ds-map-tree-2"],
    [8, 38, "--ds-map-tree-2"], [26, 38, "--ds-link"], [46, 40, "--ds-map-cushion"], [64, 46, "--ds-map-rug"],
    [18, 52, "--ds-map-rug"], [38, 54, "--ds-map-tree-2"], [56, 54, "--ds-link"],
]

function couch(f: Frame): Box[] {
    const { length, depth, part } = f
    const arm = 5
    return [
        slab(f, 2, 11, "--ds-map-sofa"),
        part(0, 0, length, 8, 13, 13, "--ds-map-sofa"),
        ...[0, length - arm].map((a) => part(a, 0, arm, depth, 13, 6, "--ds-map-sofa")),
        part(length / 2 - 5, depth / 2 - 5, 10, 10, 13, 4, "--ds-map-cushion"),
    ]
}

function logs({ length, depth, part }: Frame): Box[] {
    return range(4).flatMap((level) => {
        const shift = level % 2 ? 0.5 : 0
        return range(Math.floor((length - 8) / 9 - shift) + 1).map((i) =>
            part((i + shift) * 9, 0, 8, depth, level * 7, 6.6, (i + level) % 3 ? "--ds-map-wood-wall" : "--ds-map-wood-shade")
        )
    })
}

function toolShelf(f: Frame): Box[] {
    const { length, depth, part } = f
    return [
        // 棚板と端や背の面が重ならないように、少し大きくする
        part(-0.5, -0.5, length + 1, 3.5, 0, 46, "--ds-map-wood-shade"),
        ...[0, 20].flatMap((level, shelf) => [
            slab(f, level, 2.5, "--ds-map-wood-wall"),
            ...range(Math.floor(length / 17)).map((i) =>
                part(3 + i * 17, 4, 12, depth - 6, level + 2.5, level ? 9 : 13, GOODS_COLORS[(i * 2 + shelf) % GOODS_COLORS.length])
            ),
        ]),
    ]
}

const FURNITURE: Record<FurnitureKind, (f: Frame) => Box[]> = {
    rug: (f) => [slab(f, 0, 0.8, "--ds-map-rug"), slab(f, 0.2, 0.9, "--ds-map-cream", -6), slab(f, 0.4, 1, "--ds-map-rug", -10)],
    runner: (f) => [
        slab(f, 0, 0.8, "--ds-map-rug"),
        ...[3, f.depth - 5].map((o) => f.part(0, o, f.length, 2, 0.2, 0.9, "--ds-map-cream")),
    ],
    mat: (f) => [slab(f, 0, 3, "--ds-map-sofa"), f.part(f.length / 2 - 0.5, 0, 1, f.depth, 0.2, 3, "--ds-map-cream")],
    sofa: couch,
    armchair: couch,
    "low-table": (f) => [
        ...legs(f, 4, 11),
        slab(f, 11, 2.5, "--ds-map-wood-wall"),
        f.part(f.length / 2 - 6, f.depth / 2 - 2, 5, 5, 13.5, 5, "--ds-map-cream"),
        f.part(f.length / 2 + 3, f.depth / 2 - 7, 9, 12, 13.5, 1.5, "--ds-link"),
    ],
    "big-table": (f) => {
        const { length, depth, part } = f
        return [
            ...legs(f, 5, 21),
            slab(f, 21, 3, "--ds-map-wood-wall"),
            part(length * 0.3, depth * 0.2, length * 0.4, depth * 0.6, 24, 0.6, "--ds-map-cream"),
            part(length * 0.36, depth * 0.35, length * 0.1, depth * 0.2, 24.4, 0.5, "--ds-map-tree-2"),
            part(length * 0.52, depth * 0.5, length * 0.1, depth * 0.15, 24.4, 0.5, "--ds-link"),
            part(length * 0.12, depth * 0.4, 6, 6, 24, 7, "--ds-map-cushion"),
            part(length * 0.82, depth * 0.3, 6, 6, 24, 7, "--ds-map-cream"),
        ]
    },
    bench: (f) => [...legs(f, 3, 10), slab(f, 10, 2.5, "--ds-map-wood-wall")],
    stool: (f) => [...legs(f, 3, 11), slab(f, 11, 2.5, "--ds-map-cushion")],
    chair: (f) => [
        ...legs(f, 3, 12),
        slab(f, 12, 2.5, "--ds-map-wood-wall"),
        f.part(0, 0, f.length, 3, 14, 15, "--ds-map-wood-wall"),
    ],
    fireplace: ({ length, depth, part }) => [
        ...[0, length - 14].map((a) => part(a, 0, 14, depth, 0, 36, "--ds-map-stone-wall")),
        // 両脇の石と上面が重ならないように、間だけに置く
        part(14, 0, length - 28, depth * 0.4, 0, 36, "--ds-map-stone-shade"),
        part(-3, -1, length + 6, depth + 4, 36, 5, "--ds-map-wood-wall"),
        part(14, 0, length - 28, depth * 0.7, 41, 22, "--ds-map-stone-wall"),
        ...[20, 28, 36].map((a) => part(a, 9, 5, 9, 0, 4, "--ds-map-wood-shade")),
        part(21, 10, 18, 6, 4, 7, "--ds-map-fire"),
        part(26, 11, 9, 5, 11, 7, "--ds-map-cushion"),
    ],
    firewood: logs,
    pot: (f) => [
        slab(f, 0, 11, "--ds-map-cushion", -3),
        slab(f, 11, 10, "--ds-map-tree-2", -1),
        slab(f, 21, 9, "--ds-map-tree-1", -4),
        slab(f, 30, 6, "--ds-map-tree-2", -7),
    ],
    "tool-shelf": toolShelf,
    "practice-wall": (f) => [
        slab(f, 0, 62, "--ds-map-cream"),
        ...HOLDS.map(([a, up, color]) => f.part(a, f.depth, 6, 3, up, 5, color)),
    ],
    "coat-rack": ({ length, part }) => [
        // 柱と端の面が重ならないように、少し大きくする
        part(-0.5, 0, length + 1, 3.5, 34, 5, "--ds-map-wood-wall"),
        ...[0, length - 3].map((a) => part(a, 0, 3, 3, 0, 38, "--ds-map-wood-shade")),
        ...COAT_COLORS.map((color, i) => part(6 + i * 15, 3, 11, 6, 12, 24, color)),
    ],
    crate: (f) => [slab(f, 0, f.depth * 0.8, "--ds-map-wood-wall"), slab(f, f.depth * 0.3, 3, "--ds-map-wood-shade", 0.5)],
    barrel: (f) => [
        slab(f, 0, 24, "--ds-map-wood-wall", -1),
        ...[4, 17].map((level) => slab(f, level, 2.5, "--ds-map-stone-shade")),
    ],
    "low-shelf": (f) => [
        slab(f, 0, 22, "--ds-map-wood-shade"),
        slab(f, 22, 2, "--ds-map-wood-wall", 1),
        // 奥行の浅い向きでもはみ出さないように、棚の長さの方向に並べる
        f.part(f.length * 0.15, 4, 7, 7, 24, 9, "--ds-map-cream"),
        f.part(f.length * 0.6, 4, 12, 8, 24, 4, "--ds-link"),
    ],
    lamp: (f) => [
        slab(f, 11, 2, "--ds-map-wood-shade"),
        slab(f, 13, 6, "--ds-map-fire", -0.7),
        slab(f, 19, 1.5, "--ds-map-wood-shade"),
    ],
}

const deskTop = (f: Frame): Box[] => [
    slab(f, 22, 3, "--ds-map-wood-wall", 2),
    f.part(f.length / 2 - 6, f.depth / 2 - 8, 12, 16, 25, 0.6, "--ds-map-cream"),
]

function bookshelf(f: Frame): Box[] {
    const { length, depth, part } = f
    const books = range(Math.floor((length - 13.6) / 7.2) + 1)
    return [
        part(0, 0, length, 3, 0, 58, "--ds-map-wood-shade"),
        ...[0, length - 3].map((a) => part(a, 0, 3, depth, 0, 58, "--ds-map-wood-shade")),
        ...[0, 18, 36, 55].map((level) => slab(f, level, 3, "--ds-map-wood-shade")),
        ...range(3).flatMap((level) =>
            books
                .filter((i) => (i * 5 + level * 3) % 7 !== 0)
                .map((i) =>
                    part(5 + i * 7.2, 4, 5.6, 11, 3 + level * 18, 9 + ((i * 3 + level) % 4), BOOK_COLORS[(i + level * 2) % BOOK_COLORS.length])
                )
        ),
    ]
}

// 階段と入口の扉の形は buildModel が描く
const PROPS: Record<PropKind, (f: Frame) => Box[]> = {
    desk: (f) => [...deskTop(f), ...legs(f, 4, 22)],
    reception: (f) => [
        ...deskTop(f),
        slab(f, 0, 22, "--ds-map-wood-shade"),
        f.part(10, 7, 8, 8, 25, 8, "--ds-map-wood-shade"),
        f.part(7, 4, 14, 14, 33, 12, "--ds-map-tree-2"),
    ],
    bookshelf,
    frame: ({ length, part }) =>
        [40, 18].flatMap((level) =>
            range(Math.floor((length - 34) / 36) + 1).flatMap((column) => [
                part(4 + column * 36, 0, 30, 2, level, 18, "--ds-map-wood-shade"),
                part(7 + column * 36, 1, 24, 2, level + 3, 12, "--ds-map-cream"),
            ])
        ),
    "guide-pc": (f) => [
        slab(f, 0, 24, "--ds-map-wood-shade"),
        f.part(5, 2, 24, 5, 27, 18, "--ds-border-strong"),
        f.part(7, 6, 20, 1.5, 29, 14, "--ds-prompt"),
        f.part(7, 9, 20, 4, 24, 1.5, "--ds-border-strong"),
    ],
    board: ({ length, part }) => [
        ...[0, length - 4].map((a) => part(a, 0, 4, 4, 0, 42, "--ds-map-wood-shade")),
        // 柱と端の面が重ならないように、少し短くする
        part(0.5, 2, length - 1, 3, 16, 24, "--ds-map-wood-wall"),
        part(8, 5, length - 16, 1, 20, 16, "--ds-map-cream"),
    ],
    stairs: () => [],
    entrance: () => [],
}

// 背は立つ場所の反対側。受付の客は扉の側に立つが、上に載る物の位置は向きで変えない
function facingOf({ kind, rect: { x, y, h }, stand }: Prop): Facing {
    if (kind === "reception" || stand.y > y + h) return "front"
    if (stand.y < y) return "back"
    return stand.x < x ? "left" : "right"
}

export function itemBoxes(props: readonly Prop[], furniture: readonly Furniture[]): Box[] {
    return [
        ...props.flatMap((prop) => PROPS[prop.kind](frameOf(prop.rect, facingOf(prop)))),
        ...furniture.flatMap(({ kind, rect, facing }) => FURNITURE[kind](frameOf(rect, facing))),
    ]
}

const LABEL_ALTITUDES: Record<PropKind, number> = {
    desk: 40, reception: 52, bookshelf: 72, frame: 72, "guide-pc": 56, stairs: 60, entrance: 76, board: 52,
}
// 部屋の名前の札と同じ文字にならないように、物の種類の名前にする
const LABEL_TEXTS: Partial<Record<PropKind, string>> = { bookshelf: "本棚", reception: "受付", board: "案内板" }

export function propLabels(props: readonly Prop[]): PropLabel[] {
    return props.map(({ kind, name, rect: { x, y, w, h } }) => ({
        text: LABEL_TEXTS[kind] ?? name,
        // 階段は廊下に近い側の端
        position: { x: x + w / 2, y: kind === "stairs" ? y + h : y + h / 2 },
        altitude: LABEL_ALTITUDES[kind],
    }))
}
