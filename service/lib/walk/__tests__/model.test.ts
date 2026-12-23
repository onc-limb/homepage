import { describe, expect, it, vi } from "vitest"
import { parseColorTokens, readSpec } from "@/lib/__tests__/design-system-spec"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, findFloor, type FloorId } from "@/lib/building/floors"
import { layoutFloor, type FloorLayout, type Point, type Rect } from "@/lib/building/layout"
import { buildModel, type Box, type Model } from "@/lib/walk/model"
import { press } from "@/lib/walk/motion"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildProps } from "@/lib/walk/props"
import { itemBoxes, propLabels } from "@/lib/walk/shapes"
import { buildWorld } from "@/lib/walk/world"

/**
 * buildModel contract tests. Reference: order.md AC-1〜AC-7, Issue #411
 *
 * vitest では getSkills() が [] を返すため、world.test.ts と同じく、本物の md を読む関数に置き換える。
 */

vi.mock("@/lib/skills", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/skills")>()
    const nodeFs = await import("node:fs")
    const nodePath = await import("node:path")
    const root = nodePath.resolve(__dirname, "../../../docs/skills")
    const sources = nodeFs
        .readdirSync(root, { recursive: true, encoding: "utf-8" })
        .filter((file) => file.endsWith(".md"))
        .map((file) => ({
            key: `./${file.split(nodePath.sep).join("/")}`,
            raw: nodeFs.readFileSync(nodePath.join(root, file), "utf-8"),
        }))
    return { ...actual, getSkills: () => actual.parseSkillSources(sources) }
})

const EPSILON = 1e-6
const FLOOR_IDS = FLOORS.map((floor) => floor.id)

const WOOD = {
    floor: { color: "--ds-map-wood", pattern: "planks", jointColor: "--ds-map-wood-joint" },
    wall: { color: "--ds-map-wood-wall", pattern: "logs", jointColor: "--ds-map-wood-shade" },
}
const STONE = {
    floor: { color: "--ds-map-stone", pattern: "planks", jointColor: "--ds-map-stone-joint" },
    wall: { color: "--ds-map-stone-wall", pattern: "logs", jointColor: "--ds-map-stone-shade" },
}
const DECK = {
    floor: { color: "--ds-map-deck", pattern: "planks", jointColor: "--ds-map-deck-joint" },
    wall: { color: "--ds-map-deck-joint", pattern: "plain" },
}
const SURFACES: Record<FloorId, typeof WOOD | typeof DECK> = { b1: STONE, "1f": WOOD, "2f": WOOD, "3f": WOOD, rf: DECK }

const setUp = async (id: FloorId) => {
    const entries = await getEntries()
    const layout = layoutFloor(findFloor(id), entries.filter((entry) => entry.floor === id))
    expect(layout.rooms).not.toEqual([])
    const world = buildWorld(layout)
    return { layout, world, model: buildModel(layout, world) }
}

const climberBoxes = ({ climber }: Model): Box[] => [...climber.legs, ...climber.body]
const topOf = (box: Box): number => box.bottom + box.height
const centerOf = (rect: Rect): Point => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 })
const grow = ({ x, y, w, h }: Rect, by: number): Rect => ({ x: x - by, y: y - by, w: w + by * 2, h: h + by * 2 })
const contains = (outer: Rect, inner: Rect): boolean =>
    inner.x >= outer.x - EPSILON &&
    inner.y >= outer.y - EPSILON &&
    inner.x + inner.w <= outer.x + outer.w + EPSILON &&
    inner.y + inner.h <= outer.y + outer.h + EPSILON
const isSameRect = (a: Rect, b: Rect): boolean => contains(a, b) && contains(b, a)
const overlaps = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.w - EPSILON && b.x < a.x + a.w - EPSILON && a.y < b.y + b.h - EPSILON && b.y < a.y + a.h - EPSILON

const onlyBoxAt = (boxes: readonly Box[], rect: Rect): Box => {
    const found = boxes.filter((box) => isSameRect(box.rect, rect))
    expect(found, JSON.stringify(rect)).toHaveLength(1)
    return found[0]
}

const closedDoorsOf = ({ ground, rooms }: FloorLayout): Rect[] => [
    ...(ground ? [ground.entrance, ground.exit] : []),
    ...rooms.flatMap(({ outsideDoor }) => (outsideDoor ? [outsideDoor] : [])),
]

// 屋上の縁は階段の一部の段と同じ色なので、階段の中の箱を除いて壁を選ぶ
const wallBoxesOf = (id: FloorId, boxes: readonly Box[], { stairs }: FloorLayout): Box[] =>
    boxes.filter((box) => box.color === SURFACES[id].wall.color && !contains(stairs, box.rect))

describe("boxes", () => {
    it.each(FLOOR_IDS)("returns solid boxes, a climber and labels for %s", async (id) => {
        const { model } = await setUp(id)
        for (const list of [model.boxes, climberBoxes(model), model.labels]) expect(list).not.toHaveLength(0)
        for (const box of [...model.boxes, ...climberBoxes(model)]) {
            expect(Math.min(box.rect.w, box.rect.h, box.height), JSON.stringify(box)).toBeGreaterThan(0)
            expect(["plain", "planks", "logs"]).toContain(box.pattern)
        }
    })

    it.each(FLOOR_IDS)("uses only the color tokens of the design system on %s", async (id) => {
        const tokens = parseColorTokens(readSpec()).map(({ name }) => name)
        expect(tokens).not.toEqual([])

        const { model } = await setUp(id)
        const colors = [...model.boxes, ...climberBoxes(model)].flatMap((box) =>
            box.pattern === "plain" ? [box.color] : [box.color, box.jointColor]
        )
        expect(colors.filter((color) => !tokens.includes(color))).toEqual([])
    })
})

describe("floor, corridor and foundation", () => {
    it.each(FLOOR_IDS)("lays the floor of %s in its material with its surface at 0", async (id) => {
        const { layout, model } = await setUp(id)
        const floor = onlyBoxAt(model.boxes, layout.building)
        expect(floor).toMatchObject(SURFACES[id].floor)
        expect(topOf(floor)).toBeCloseTo(0, 6)
    })

    it.each(FLOOR_IDS)("raises the corridor of %s slightly above the floor", async (id) => {
        const { layout, model } = await setUp(id)
        const corridor = onlyBoxAt(model.boxes, layout.corridor)
        expect(corridor).toMatchObject({ color: "--ds-map-corridor", pattern: "plain" })
        expect(topOf(corridor)).toBeGreaterThan(0)
        expect(topOf(corridor)).toBeLessThan(2)
    })

    it.each(FLOOR_IDS)("puts a wider foundation right under the floor of %s", async (id) => {
        const { layout, model } = await setUp(id)
        const foundation = onlyBoxAt(model.boxes, grow(layout.building, 8))
        expect(foundation).toMatchObject({ color: "--ds-map-slab", height: 13 })
        expect(topOf(foundation)).toBeCloseTo(onlyBoxAt(model.boxes, layout.building).bottom, 6)
    })
})

describe("walls", () => {
    it.each(FLOOR_IDS)("stands the walls of the world on %s, high only at the far side of a room floor", async (id) => {
        const { world, model } = await setUp(id)
        for (const { rect, isFarOuterWall } of world.walls) {
            const height = isFarOuterWall && id !== "rf" ? 66 : 14
            expect(onlyBoxAt(model.boxes, rect)).toMatchObject({ ...SURFACES[id].wall, bottom: 0, height })
        }
    })

    it.each(["b1", "1f", "2f"] as const)("covers the corner of the rooms beside the stairs of %s", async (id) => {
        const { layout, model } = await setUp(id)
        const covering = wallBoxesOf(id, model.boxes, layout).filter(({ rect }) => contains(rect, { x: 640, y: 230, w: 3, h: 3 }))
        expect(covering).toEqual([expect.objectContaining({ ...SURFACES[id].wall, bottom: 0, height: 14 })])
    })

    it.each(FLOOR_IDS)("adds no wall to %s except at the corner beside the stairs", async (id) => {
        const { layout, world, model } = await setUp(id)
        const added = wallBoxesOf(id, model.boxes, layout).filter((box) => !world.walls.some(({ rect }) => isSameRect(rect, box.rect)))
        const nearCorner: Rect = { x: 634, y: 224, w: 12, h: 12 }
        expect(added.filter(({ rect }) => id === "rf" || !contains(nearCorner, rect))).toEqual([])
    })

    it.each(FLOOR_IDS)("leaves the way from the corridor to the rooms of %s open", async (id) => {
        const { layout, model } = await setUp(id)
        const ground = topOf(onlyBoxAt(model.boxes, layout.corridor))
        for (const { door, name } of layout.rooms) {
            expect(model.boxes.filter((box) => topOf(box) > ground + EPSILON && overlaps(box.rect, door)), name).toEqual([])
        }
    })
})

describe("stairs", () => {
    it.each(FLOOR_IDS)("climbs 11 steps of 7 from the corridor to the back on %s", async (id) => {
        const { layout, model } = await setUp(id)
        const { stairs } = layout
        const steps = model.boxes.filter((box) => contains(stairs, box.rect)).sort((a, b) => b.rect.y - a.rect.y)
        expect(steps).toHaveLength(11)

        steps.forEach((step, i) => {
            const front = i === 0 ? stairs.y + stairs.h : steps[i - 1].rect.y
            // 両脇は壁の内側の面まで
            expect(step.rect).toMatchObject({ x: stairs.x + 3, w: stairs.w - 6 })
            expect(step.rect.y + step.rect.h).toBeCloseTo(front, 6)
            expect(topOf(step)).toBeCloseTo(7 * (i + 1), 6)
            // 前の段との間に、向こうが見えるすき間を残さない
            expect(step.bottom).toBeLessThanOrEqual(7 * i)
        })
        expect(steps[10].rect.y).toBeCloseTo(stairs.y, 6)
    })

    it.each(FLOOR_IDS)("alternates the floor color and the joint color on the steps of %s", async (id) => {
        const { layout, model } = await setUp(id)
        const colors = model.boxes
            .filter((box) => contains(layout.stairs, box.rect))
            .sort((a, b) => b.rect.y - a.rect.y)
            .map((box) => box.color)
        const { color, jointColor } = SURFACES[id].floor
        expect([...new Set(colors)].sort()).toEqual([color, jointColor].sort())
        expect(colors.filter((value, i) => value === colors[i + 1])).toEqual([])
    })
})

describe("surfaces", () => {
    it.each(FLOOR_IDS)("never puts the tops of two colors at the same height in the same place on %s", async (id) => {
        const { boxes } = (await setUp(id)).model
        const flickering = boxes.flatMap((a, i) =>
            boxes
                .slice(i + 1)
                .filter((b) => a.color !== b.color && Math.abs(topOf(a) - topOf(b)) < EPSILON && overlaps(a.rect, b.rect))
                .map((b) => [a, b])
        )
        expect(flickering).toEqual([])
    })
})

describe("closed doors and the outside", () => {
    it.each([
        ["b1", 0],
        ["1f", 2],
        ["2f", 0],
        ["3f", 0],
        ["rf", 3],
    ] as const)("closes the outside doors of %s (%i) with a leaf and a handle", async (id, count) => {
        const { layout, model } = await setUp(id)
        const doors = closedDoorsOf(layout)
        const leaves = model.boxes.filter((box) => box.color === "--ds-map-wood-shade")
        const handles = model.boxes.filter((box) => box.color === "--ds-accent")
        expect([doors.length, leaves.length, handles.length]).toEqual([count, count, count])

        for (const door of doors) {
            // 外壁と面が重ならないように、扉は少し大きくてよい
            const leaf = leaves.find(({ rect }) => contains(rect, door) && contains(grow(door, 2), rect))
            expect(leaf, JSON.stringify(door)).toMatchObject({ bottom: 0, height: 66 })

            const handle = handles.find(({ rect }) => overlaps(rect, door))
            expect(handle, JSON.stringify(door)).toBeDefined()
            // 扉の板に埋もれると見えない
            expect(contains(leaf!.rect, handle!.rect)).toBe(false)
            expect(handle!.bottom).toBeGreaterThan(0)
            expect(topOf(handle!)).toBeLessThan(66)
        }
    })

    it("lays the deck and the entrance step of 1F below the floor", async () => {
        const { layout, model } = await setUp("1f")
        const deck = onlyBoxAt(model.boxes, layout.ground!.deck)
        const entranceStep = onlyBoxAt(model.boxes, layout.ground!.entranceStep)
        expect(deck).toMatchObject(DECK.floor)
        expect(entranceStep).toMatchObject(DECK.floor)
        expect(topOf(deck)).toBeCloseTo(-4, 6)
        expect(topOf(entranceStep)).toBeLessThan(0)
    })

    it.each(["b1", "2f", "3f", "rf"] as const)("has nothing but the foundation below the floor of %s", async (id) => {
        const { model } = await setUp(id)
        expect(model.boxes.filter((box) => topOf(box) < 0).map((box) => box.color)).toEqual(["--ds-map-slab"])
    })
})

describe("climber and labels", () => {
    it.each(FLOOR_IDS)("stands the climber on the floor of %s within 12 of its feet", async (id) => {
        const climber = climberBoxes((await setUp(id)).model)
        expect(Math.min(...climber.map((box) => box.bottom))).toBe(0)
        const reaches = climber.flatMap(({ rect }) => [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h].map(Math.abs))
        expect(Math.max(...reaches)).toBeLessThanOrEqual(12)
    })

    it("tells the left and the right leg from the rest of the climber", async () => {
        const { legs, body } = (await setUp("1f")).model.climber
        expect(legs.map(({ rect, bottom, height }) => ({ ...rect, bottom, height }))).toEqual([
            { x: -6, y: -3, w: 5, h: 6, bottom: 0, height: 16 },
            { x: 1, y: -3, w: 5, h: 6, bottom: 0, height: 16 },
        ])
        expect(body).toHaveLength(5)
    })

    it("turns the brim of the hat to the front (+y) and the backpack to the back", async () => {
        const climber = climberBoxes((await setUp("1f")).model)
        const head = climber.find((box) => box.color === "--ds-map-skin")!
        const backpack = climber.find((box) => box.color === "--ds-accent")!
        const hat = climber.filter((box) => box.color === "--ds-prompt")
        expect(hat.some(({ rect }) => rect.y >= head.rect.y + head.rect.h - EPSILON)).toBe(true)
        expect(backpack.rect.y + backpack.rect.h).toBeLessThan(0)
    })

    it.each(FLOOR_IDS)("puts the name of each room of %s at the middle of its door", async (id) => {
        const { layout, model } = await setUp(id)
        expect(model.labels).toEqual(layout.rooms.map(({ name, door }) => ({ text: name, position: centerOf(door) })))
    })
})

describe("inside", () => {
    // 物と家具も置いた階
    const setUpInside = async (id: FloorId) => {
        const entries = (await getEntries()).filter((entry) => entry.floor === id)
        const { layout, world } = await setUp(id)
        const props = buildProps(layout, entries)
        const boxes = itemBoxes(props, buildFurniture(layout, props))
        const model = buildModel(layout, world, { props, boxes, propLabels: propLabels(props) })
        const added = [...model.highWalls, ...model.ceiling]
        return { layout, world, props, model, added, inside: [...model.boxes.filter((box) => !model.lowWalls.includes(box)), ...added] }
    }

    it.each(["b1", "1f", "2f", "3f"] as const)("stands every wall of %s up to 88, over the doors too, under a ceiling with beams", async (id) => {
        const { layout, world, model, inside } = await setUpInside(id)
        const { wall } = SURFACES[id]
        for (const { rect } of world.walls) expect(onlyBoxAt(inside, rect)).toMatchObject({ ...wall, bottom: 0, height: 88 })
        for (const door of world.doors) expect(onlyBoxAt(inside, door)).toMatchObject({ ...wall, bottom: 66, height: 22 })
        expect(world.doors).toHaveLength(layout.rooms.length)
        expect(inside.filter((box) => box.pattern === "logs" && topOf(box) < 88)).toEqual([])

        const [beams, others] = [true, false].map((low) => model.ceiling.filter(({ bottom }) => (bottom < 88) === low))
        expect(beams.map(({ rect, bottom, height }) => [rect.x, bottom, height])).toEqual([60, 180, 300, 420, 540, 660].map((x) => [x, 82, 6]))
        // 階段の上を通る梁だけが、階段の手前で終わる
        expect(beams.map(({ rect }) => [rect.w, rect.y, rect.y + rect.h])).toEqual([0, 0, 0, 0, 0, 230].map((y) => [6, y, layout.building.h]))
        const slabs = others.filter(({ bottom, height }) => bottom === 88 && height === 2)
        const area = (rects: Rect[]) => rects.reduce((sum, { w, h }) => sum + w * h, 0)
        expect(slabs.filter(({ rect }) => !contains(layout.building, rect) || overlaps(rect, layout.stairs))).toEqual([])
        expect(slabs.flatMap((a, i) => slabs.slice(i + 1).filter((b) => overlaps(a.rect, b.rect)))).toEqual([])
        expect(area(slabs.map(({ rect }) => rect))).toBeCloseTo(area([layout.building]) - area([layout.stairs]), 6)
        const colors: string[] = "jointColor" in wall ? [wall.color, wall.jointColor] : []
        expect(model.ceiling.filter(({ color }) => !colors.includes(color))).toEqual([])
    })

    it.each(["b1", "1f", "2f", "3f"] as const)("opens the ceiling of %s over the stairs, walled in up to 148 under a lid", async (id) => {
        const { layout: { stairs }, model } = await setUpInside(id)
        const { wall } = SURFACES[id]
        const over = model.ceiling.filter(({ rect }) => overlaps(rect, stairs))
        const [lids, sides] = [true, false].map((high) => over.filter(({ bottom }) => (bottom >= 148) === high))
        expect(lids).toEqual([expect.objectContaining({ bottom: 148, color: "jointColor" in wall ? wall.jointColor : wall.color })])
        expect(contains(lids[0].rect, stairs)).toBe(true)

        for (const side of sides) {
            expect(side).toMatchObject({ color: wall.color, bottom: 88, height: 60 })
            const thickness = Math.min(side.rect.w, side.rect.h)
            expect(thickness).toBeGreaterThanOrEqual(2)
            expect(thickness).toBeLessThanOrEqual(6)
        }
        // 中は空いていて、縁に沿ってすき間が無い
        expect(sides.filter(({ rect }) => overlaps(rect, grow(stairs, -6)))).toEqual([])
        const { x, y, w, h } = grow(stairs, -1)
        const edge = Array.from({ length: 101 }, (_, i) => i / 100).flatMap((t) => [[x + w * t, y], [x + w * t, y + h], [x, y + h * t], [x + w, y + h * t]])
        const isOpen = ([px, py]: number[]) => !sides.some(({ rect }) => contains(rect, { x: px, y: py, w: 0, h: 0 }))
        expect(edge.filter(isOpen)).toEqual([])
    })

    it("leaves the roof as it is, without a ceiling or high walls", async () => {
        const { model, inside } = await setUpInside("rf")
        expect(inside).toEqual(model.boxes)
    })

    it.each(FLOOR_IDS)("never puts two colors in the same plane on %s", async (id) => {
        const { layout, inside, added } = await setUpInside(id)
        const { x, y, w, h } = layout.building
        const hidden = [[x, x + w], [y, y + h], [0]] // 外壁の中と、床に付いた底は見えない
        const spans = ({ rect, bottom, height }: Box) => [[rect.x, rect.x + rect.w], [rect.y, rect.y + rect.h], [bottom, bottom + height]]
        const isCoplanar = (a: Box, b: Box) => {
            const [one, other] = [spans(a), spans(b)]
            const crosses = one.map(([from, to], i) => from < other[i][1] - EPSILON && other[i][0] < to - EPSILON)
            // 同じ側を向く面が同じ位置にあり、残りの 2 つの向きで重なる
            return one.some((span, i) =>
                span.some((at, side) => !hidden[i].includes(at) && Math.abs(at - other[i][side]) < EPSILON) && crosses.every((cross, j) => cross || j === i)
            )
        }
        const flickers = added.flatMap((a) => inside.filter((b) => a.color !== b.color && isCoplanar(a, b)).map((b) => [a, b]))
        expect(flickers).toEqual([])
    })

    it.each(FLOOR_IDS)("brings the labels of the props of %s to the side to stand on, where a press means the prop", async (id) => {
        const { world, props, model } = await setUpInside(id)
        expect(model.insidePropLabels).toHaveLength(props.length)
        props.forEach((prop, i) => {
            const { text, position, altitude } = model.insidePropLabels[i]
            const { x, y } = centerOf(prop.rect)
            const at = prop.kind === "stairs" ? [x, prop.rect.y + prop.rect.h - 10] : [x + (prop.stand.x - x) * 0.3, y + (prop.stand.y - y) * 0.3]
            expect([text, altitude], prop.id).toEqual([model.propLabels[i].text, Math.min(70, model.propLabels[i].altitude)])
            expect([position.x, position.y], prop.id).toEqual(at.map((value) => expect.closeTo(value, 6)))
            const there = { position: prop.stand, facing: { x: 0, y: 1 }, path: [], goal: null, walked: 0, pitch: 0, aimed: false }
            expect(press(world, props, there, position, "inside").goal?.id).toBe(prop.id)
        })
    })
})

describe("purity", () => {
    it.each(["1f", "rf"] as const)("does not modify its input and returns the same result for %s", async (id) => {
        const { layout, world, model } = await setUp(id)
        const before = structuredClone({ layout, world })
        expect(buildModel(layout, world)).toEqual(model)
        expect({ layout, world }).toEqual(before)
    })
})
