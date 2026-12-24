import { describe, expect, it, vi } from "vitest"
import { parseColorTokens, readSpec } from "@/lib/__tests__/design-system-spec"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, findFloor, type FloorId } from "@/lib/building/floors"
import { layoutFloor, type LayoutEntry, type Rect } from "@/lib/building/layout"
import { buildFurniture, type Facing, type Furniture, type FurnitureKind } from "@/lib/walk/furniture"
import { buildModel, type Box, type ColorToken } from "@/lib/walk/model"
import { buildProps, type Prop, type PropKind } from "@/lib/walk/props"
import { itemBoxes, propLabels } from "@/lib/walk/shapes"
import { buildWorld } from "@/lib/walk/world"
import { categoryOrder } from "@/lib/skills-meta"

/**
 * itemBoxes / propLabels contract tests. Reference: order.md AC-1〜AC-5, Issue #412
 *
 * vitest では getSkills() が [] を返すため、model.test.ts と同じく、本物の md を読む関数に置き換える。
 */

vi.mock("@/lib/skills", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/skills")>()
    const nodeFs = await import("node:fs")
    const nodePath = await import("node:path")
    const root = nodePath.resolve(__dirname, "../../../docs/skills")
    const files = nodeFs.readdirSync(root, { recursive: true, encoding: "utf-8" }).filter((file) => file.endsWith(".md"))
    const sources = files.map((file) => ({
        key: `./${file.split(nodePath.sep).join("/")}`,
        raw: nodeFs.readFileSync(nodePath.join(root, file), "utf-8"),
    }))
    return { ...actual, getSkills: () => actual.parseSkillSources(sources) }
})

const EPSILON = 1e-6
const MAX_OVERHANG = 4
const FLOOR_IDS = FLOORS.map((floor) => floor.id)
const FACINGS: Facing[] = ["front", "back", "left", "right"]
const OPPOSITE: Record<Facing, Facing> = { front: "back", back: "front", left: "right", right: "left" }

// 実データにある大きさ。背に沿った長さと、背からの奥行
const SIZES: Record<FurnitureKind, [length: number, depth: number]> = {
    rug: [130, 92], runner: [706, 26], mat: [80, 56], sofa: [68, 26], armchair: [28, 26],
    "low-table": [28, 32], "big-table": [90, 40], bench: [60, 10], stool: [14, 14], chair: [18, 15],
    fireplace: [64, 24], firewood: [34, 18], pot: [18, 18], "tool-shelf": [66, 16], "practice-wall": [80, 9],
    "coat-rack": [52, 10], crate: [28, 28], barrel: [20, 20], "low-shelf": [30, 14], lamp: [5, 5],
}

const isSideways = (facing: Facing): boolean => facing === "left" || facing === "right"
const furnitureOf = (kind: FurnitureKind, facing: Facing): Furniture => {
    const [length, depth] = SIZES[kind]
    const [w, h] = isSideways(facing) ? [depth, length] : [length, depth]
    return { kind, facing, passable: false, rect: { x: 100, y: 200, w, h } }
}
const turned = (...kinds: FurnitureKind[]) => kinds.flatMap((kind) => FACINGS.map((facing) => furnitureOf(kind, facing)))
const TURNED = turned(...(Object.keys(SIZES) as FurnitureKind[]))

const setUp = async (id: FloorId) => {
    const entries = (await getEntries()).filter((entry) => entry.floor === id)
    const layout = layoutFloor(findFloor(id), entries)
    const props = buildProps(layout, entries)
    return { layout, world: buildWorld(layout), props, furniture: buildFurniture(layout, props) }
}
const allProps = async (kind: PropKind): Promise<Prop[]> => {
    const props = (await Promise.all(FLOOR_IDS.map(setUp))).flatMap((floor) => floor.props).filter((prop) => prop.kind === kind)
    expect(props).not.toEqual([])
    return props
}
// 物の種類の名前の札。ほかの物の札は、物の名前をそのまま出す
const KIND_LABELS: Partial<Record<PropKind, string>> = { bookshelf: "本棚", reception: "受付", board: "案内板" }

const drawnByModel = ({ kind }: Prop): boolean => kind === "stairs" || kind === "entrance"

const topOf = (box: Box): number => box.bottom + box.height
const contains = (outer: Rect, inner: Rect, margin = 0): boolean =>
    FACINGS.every((side) => gapAt(outer, inner, side) >= -margin - EPSILON)
const overlaps = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.w - EPSILON && b.x < a.x + a.w - EPSILON && a.y < b.y + b.h - EPSILON && b.y < a.y + a.h - EPSILON

// outer の side の縁から、inner の同じ側の縁まで
function gapAt(outer: Rect, inner: Rect, side: Facing): number {
    if (side === "front") return outer.y + outer.h - inner.y - inner.h
    if (side === "back") return inner.y - outer.y
    if (side === "left") return inner.x - outer.x
    return outer.x + outer.w - inner.x - inner.w
}
const lengthOf = ({ w, h }: Rect, facing: Facing): number => (isSideways(facing) ? h : w)
const depthOf = ({ w, h }: Rect, facing: Facing): number => (isSideways(facing) ? w : h)
const spanning = (rect: Rect, boxes: Box[], facing: Facing): Box[] =>
    boxes.filter((box) => lengthOf(box.rect, facing) >= lengthOf(rect, facing) - EPSILON)
const sideOfStand = ({ rect, stand }: Prop): Facing => FACINGS.find((side) => gapAt(rect, { ...stand, w: 0, h: 0 }, side) < 0)!

// 背は、端から端まで続く箱のうち一番背の高いもの。同じ高さの脇板を背と取り違えないように、全部を調べる
function expectBackAwayFrom(facing: Facing, rect: Rect, boxes: Box[]): void {
    const spans = spanning(rect, boxes, facing)
    const height = Math.max(...spans.map((box) => box.height))
    for (const back of spans.filter((box) => box.height === height)) {
        expect(Math.abs(gapAt(rect, back.rect, OPPOSITE[facing]))).toBeLessThanOrEqual(1)
        expect(gapAt(rect, back.rect, facing)).toBeGreaterThan(depthOf(rect, facing) / 2)
    }
}

function expectInFront(facing: Facing, boxes: Box[], front: ColorToken, behind: ColorToken): void {
    const colored = (color: ColorToken) => boxes.filter((box) => box.color === color)
    const nearest = (color: ColorToken) => Math.min(...colored(color).map((box) => gapAt({ x: 0, y: 0, w: 0, h: 0 }, box.rect, facing)))
    for (const color of [front, behind]) expect(colored(color), color).not.toEqual([])
    expect(nearest(front)).toBeLessThan(nearest(behind))
}

function expectSolid(rect: Rect, boxes: Box[], label: string): void {
    expect(boxes, label).not.toEqual([])
    const isSolid = (box: Box) => Math.min(box.rect.w, box.rect.h, box.height) > 0 && box.bottom >= 0
    expect(boxes.filter((box) => !isSolid(box) || !contains(rect, box.rect, MAX_OVERHANG)), label).toEqual([])
}

describe("itemBoxes(): boxes", () => {
    it.each(FLOOR_IDS)("makes solid boxes on the floor for every prop and furniture of %s", async (id) => {
        const { props, furniture } = await setUp(id)
        for (const prop of props.filter((candidate) => !drawnByModel(candidate))) {
            expectSolid(prop.rect, itemBoxes([prop], []), prop.id)
        }
        for (const item of furniture) expectSolid(item.rect, itemBoxes([], [item]), item.kind)
        // 階段と入口の扉は buildModel が描く
        expect(itemBoxes(props.filter(drawnByModel), [])).toEqual([])
    })

    it.each(TURNED)("makes solid boxes for $kind facing $facing", (item) => {
        expectSolid(item.rect, itemBoxes([], [item]), item.kind)
    })

    it("uses only the color tokens of the design system", async () => {
        const tokens = parseColorTokens(readSpec()).map(({ name }) => name)
        const floors = await Promise.all(FLOOR_IDS.map(setUp))
        const boxes = [...floors.flatMap(({ props, furniture }) => itemBoxes(props, furniture)), ...itemBoxes([], TURNED)]
        const colors = boxes.flatMap((box) => (box.pattern === "plain" ? [box.color] : [box.color, box.jointColor]))
        expect([...new Set(colors)].filter((color) => !tokens.includes(color))).toEqual([])
    })

    it.each(["rug", "runner", "mat"] as const)("keeps %s thin enough to walk on", (kind) => {
        expect(Math.max(...itemBoxes([], [furnitureOf(kind, "front")]).map(topOf))).toBeLessThanOrEqual(4)
    })

    it("puts more books on a longer bookshelf, all of them between its ends", async () => {
        const shelves = (await allProps("bookshelf")).map((shelf) => {
            const ends: Facing[] = isSideways(sideOfStand(shelf)) ? ["front", "back"] : ["left", "right"]
            const books = itemBoxes([shelf], []).filter((box) => box.color !== "--ds-map-wood-shade")
            const outside = books.filter((book) => ends.some((end) => gapAt(shelf.rect, book.rect, end) < -EPSILON))
            expect(outside, shelf.id).toEqual([])
            return { length: lengthOf(shelf.rect, sideOfStand(shelf)), books: books.length }
        })
        const [shortest, longest] = [Math.min, Math.max].map((pick) => pick(...shelves.map(({ length }) => length)))
        const booksAt = (length: number) => shelves.find((shelf) => shelf.length === length)!.books
        expect(booksAt(shortest)).toBeGreaterThan(0)
        expect(booksAt(longest)).toBeGreaterThan(booksAt(shortest))
    })
})

describe("itemBoxes(): directions", () => {
    it.each(turned("sofa", "armchair", "chair", "tool-shelf"))("puts the back of $kind facing $facing behind it", (item) => {
        expectBackAwayFrom(item.facing, item.rect, itemBoxes([], [item]))
    })

    it("puts the back of the bookshelves on the wall, away from the stand", async () => {
        const shelves = await allProps("bookshelf")
        expect(new Set(shelves.map(sideOfStand))).toEqual(new Set(["front", "right"]))
        for (const shelf of shelves) expectBackAwayFrom(sideOfStand(shelf), shelf.rect, itemBoxes([shelf], []))
    })

    it.each([
        ["board", "--ds-map-cream", "--ds-map-wood-wall"],
        ["frame", "--ds-map-cream", "--ds-map-wood-shade"],
    ] as const)("shows the paper of the %s on the side of the stand", async (kind, paper, wood) => {
        for (const prop of await allProps(kind)) expectInFront(sideOfStand(prop), itemBoxes([prop], []), paper, wood)
    })

    it.each(FACINGS)("opens the fireplace to the %s", (facing) => {
        expectInFront(facing, itemBoxes([], [furnitureOf("fireplace", facing)]), "--ds-map-fire", "--ds-map-stone-shade")
    })

    it.each(turned("bench", "low-shelf"))("gives no back to $kind facing $facing", (item) => {
        const boards = spanning(item.rect, itemBoxes([], [item]), item.facing)
        expect(boards.filter((box) => depthOf(box.rect, item.facing) < depthOf(item.rect, item.facing) / 2)).toEqual([])
    })

    it.each([[90, 40], [40, 90]])("keeps the legs and the things on a %i x %i big table inside it", (w, h) => {
        const rect = { x: 100, y: 200, w, h }
        const boxes = itemBoxes([], [{ kind: "big-table", facing: "front", passable: false, rect }])
        const board = boxes.find((box) => contains(box.rect, rect))!
        expect(boxes.some((box) => topOf(box) <= board.bottom + EPSILON)).toBe(true)
        expect(boxes.some((box) => box.bottom >= topOf(board) - EPSILON)).toBe(true)
        expect(boxes.filter((box) => !contains(rect, box.rect))).toEqual([])
    })
})

describe("itemBoxes(): the back of the tool shelf", () => {
    it.each(["front", "back", "left", "right"] as const)("puts the board behind the shelves, not in the same plane, when it faces %s", (facing) => {
        const turnedRect = facing === "front" || facing === "back" ? { x: 100, y: 100, w: 66, h: 16 } : { x: 100, y: 100, w: 16, h: 66 }
        const boxes = itemBoxes([], [{ kind: "tool-shelf", facing, passable: false, rect: turnedRect }])
        const sides = ({ rect: { x, y, w, h } }: Box) => [x, x + w, y, y + h]
        const board = boxes.find((box) => box.height === 46)!
        for (const box of boxes.filter((other) => other !== board)) {
            expect(sides(box).filter((side, i) => Math.abs(side - sides(board)[i]) < EPSILON)).toEqual([])
        }
    })
})

describe("the lodge with its props and furniture", () => {
    it.each(FLOOR_IDS)("never puts the tops of two colors at the same height in the same place on %s", async (id) => {
        const { layout, world, props, furniture } = await setUp(id)
        const items = { props, boxes: itemBoxes(props, furniture), propLabels: propLabels(props) }
        const { boxes } = buildModel(layout, world, items)
        expect(boxes).toHaveLength(buildModel(layout, world).boxes.length + items.boxes.length)
        const flickers = (a: Box, b: Box) =>
            a.color !== b.color && Math.abs(topOf(a) - topOf(b)) < EPSILON && overlaps(a.rect, b.rect)
        expect(boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => flickers(a, b)).map((b) => [a, b]))).toEqual([])
    })

    it.each(FLOOR_IDS)("puts one label over each prop of %s without repeating the names of the rooms", async (id) => {
        const { layout, props } = await setUp(id)
        const labels = propLabels(props)
        expect(labels.map(({ text, position }) => ({ text, position }))).toEqual(
            props.map(({ kind, name, rect: { x, y, w, h } }) => ({
                text: KIND_LABELS[kind] ?? name,
                // 階段は廊下に近い側の端
                position: { x: x + w / 2, y: kind === "stairs" ? y + h : y + h / 2 },
            }))
        )
        expect(labels.filter(({ text }) => layout.rooms.some(({ name }) => name === text))).toEqual([])
        props.forEach((prop, i) => {
            expect(labels[i].altitude, prop.id).toBeGreaterThan(Math.max(0, ...itemBoxes([prop], []).map(topOf)))
        })
    })

    // 紙が 0 件で出ていない分類（ノート・本）や分野も、紙が置かれたときに重ならないように、全部の部屋を作って調べる
    it.each(FLOOR_IDS)("never gives a room of %s the name of a kind of prop, whichever groups have papers", async (id) => {
        const { groups } = findFloor(id)
        const entries: LayoutEntry[] =
            id === "rf"
                ? (await getEntries()).filter((entry) => entry.floor === id)
                : groups.flatMap(({ slug, roomName }) =>
                      (roomName === null ? categoryOrder : [slug]).map((room) => ({
                          path: `~/${id}/${slug}/${room}/paper.md`, floor: id, group: slug, room, title: room,
                      }))
                  )
        const { rooms } = layoutFloor(findFloor(id), entries)
        expect(rooms).toHaveLength(entries.length)
        expect(rooms).not.toEqual([])
        expect(new Set(rooms.flatMap(({ group }) => group ?? []))).toEqual(new Set(groups.map(({ slug }) => slug)))
        expect(rooms.map(({ name }) => name).filter((name) => Object.values(KIND_LABELS).includes(name))).toEqual([])
    })

    it("does not modify its input and returns the same result", async () => {
        const { props, furniture } = await setUp("1f")
        const before = structuredClone({ props, furniture })
        const run = () => [itemBoxes(props, furniture), propLabels(props)]
        expect(run()).toEqual(run())
        expect({ props, furniture }).toEqual(before)
    })
})
