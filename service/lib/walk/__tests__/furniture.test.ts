import { describe, expect, it, vi } from "vitest"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, findFloor, type FloorId, type GroupSlug } from "@/lib/building/floors"
import type { GuideEntry } from "@/lib/building/guide"
import { layoutFloor, type FloorLayout, type Point, type Rect } from "@/lib/building/layout"
import { categoryOrder } from "@/lib/skills-meta"
import { buildFurniture, type Facing, type Furniture, type FurnitureKind } from "@/lib/walk/furniture"
import { buildProps, propInReach } from "@/lib/walk/props"
import { buildWorld, findPath, move, type World } from "@/lib/walk/world"

/**
 * buildFurniture contract tests. Reference: order.md AC-1〜AC-7, Issue #410
 *
 * vitest では getSkills() が [] を返すため、props.test.ts と同じく、本物の md を読む関数に置き換える。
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

const FLOOR_IDS = FLOORS.map((floor) => floor.id)
const EPSILON = 1e-6
const DOOR_CLEARANCE = 24
const STAND_CLEARANCE = 10
const SECTION_WIDTH = 180
const PATHFINDING_TIMEOUT = 30_000 // 部屋の多い階の経路探索は、負荷が高いと既定の 5 秒を超える

const FACINGS: Facing[] = ["back", "front", "left", "right"]
const PASSABLE_KINDS: FurnitureKind[] = ["rug", "runner", "mat", "lamp"]
const SOLID_KINDS: FurnitureKind[] = [
    ...(["sofa", "armchair", "low-table", "big-table", "bench", "stool", "chair", "fireplace"] as const),
    ...(["firewood", "pot", "tool-shelf", "practice-wall", "coat-rack", "crate", "barrel", "low-shelf"] as const),
]

const setUp = (id: FloorId, entries: GuideEntry[]) => {
    const layout = layoutFloor(findFloor(id), entries)
    const props = buildProps(layout, entries)
    const furniture = buildFurniture(layout, props)
    const solids = furniture.filter((item) => !item.passable)
    const world = buildWorld(layout, [...props, ...solids].map(({ rect }) => rect))
    return { layout, props, furniture, solids, world }
}

type Setup = ReturnType<typeof setUp>

const setUpReal = async (id: FloorId): Promise<Setup> => {
    const entries = (await getEntries()).filter((entry) => entry.floor === id)
    expect(entries).not.toEqual([])
    return setUp(id, entries)
}

// 部屋の並び順に counts[i] 枚ずつ紙を置く。2F の最初の部屋は、分野で分かれない経歴
const papers = (floor: "b1" | "2f", counts: number[]): GuideEntry[] =>
    counts.flatMap((count, i) => {
        const isHistories = floor === "2f" && i === 0
        const group = isHistories ? "histories" : floor === "2f" ? "skills" : "studies"
        const room = isHistories ? "histories" : categoryOrder[i]
        return Array.from({ length: count }, (_, n) => ({
            path: `~/${floor}/${group}/${room}/${n}.md`,
            floor,
            group,
            room,
            title: `${room} ${n}`,
            excerpt: `paper ${n}`,
            href: `/${floor}/${group}/${n}`,
        }))
    })

// 3F の分類ごとに、紙を counts の枚数ずつ置く
const thirdFloor = (counts: Partial<Record<GroupSlug, number>>): GuideEntry[] =>
    (Object.entries(counts) as [GroupSlug, number][]).flatMap(([group, count]) =>
        Array.from({ length: count }, (_, n) => ({
            path: `~/3f/${group}/${n}.md`,
            floor: "3f" as const,
            group,
            room: group,
            title: `${group} ${n}`,
            excerpt: `paper ${n}`,
            href: `/3f/${group}/${n}`,
        }))
    )

const contains = (outer: Rect, inner: Rect): boolean =>
    inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h

const overlaps = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.w - EPSILON && b.x < a.x + a.w - EPSILON && a.y < b.y + b.h - EPSILON && b.y < a.y + a.h - EPSILON

const distanceTo = ({ x, y, w, h }: Rect, point: Point): number =>
    Math.hypot(Math.max(x - point.x, 0, point.x - x - w), Math.max(y - point.y, 0, point.y - y - h))

const itemsIn = (items: Furniture[], area: Rect): Furniture[] => items.filter(({ rect }) => contains(area, rect))

const kindsIn = (items: Furniture[], area: Rect): FurnitureKind[] => itemsIn(items, area).map(({ kind }) => kind)

const doorClearances = ({ rooms, ground }: FloorLayout): Rect[] => {
    const aroundDoors = rooms.map(({ door }) => ({ ...door, y: door.y - DOOR_CLEARANCE, h: door.h + DOOR_CLEARANCE * 2 }))
    const frontWallDoors = [...rooms.flatMap(({ outsideDoor }) => outsideDoor ?? []), ...(ground ? [ground.exit] : [])]
    const insideFrontWall = frontWallDoors.map((door) => ({ ...door, y: door.y - DOOR_CLEARANCE, h: door.h + DOOR_CLEARANCE }))
    const insideEntrance = (ground ? [ground.entrance] : []).map(({ x, w, ...rest }) => ({ ...rest, x: x - DOOR_CLEARANCE, w: w + DOOR_CLEARANCE }))
    return [...aroundDoors, ...insideFrontWall, ...insideEntrance]
}

// 180 ごとの区切り。余りが 90 未満なら最後の区切りに含める
const sectionsOf = (room: Rect): Rect[] => {
    const count = Math.floor(room.w / SECTION_WIDTH) + (room.w % SECTION_WIDTH >= SECTION_WIDTH / 2 ? 1 : 0)
    return Array.from({ length: count }, (_, i) => {
        const x = room.x + SECTION_WIDTH * i
        return { ...room, x, w: i === count - 1 ? room.x + room.w - x : SECTION_WIDTH }
    })
}

const expectPlaced = ({ layout, props, furniture, solids, world }: Setup): void => {
    const areas = [layout.corridor, ...layout.rooms.map(({ rect }) => rect)]
    expect(furniture.filter(({ rect }) => !areas.some((area) => contains(area, rect)))).toEqual([])
    expect(furniture.filter(({ rect }) => world.walls.some((wall) => overlaps(rect, wall.rect)))).toEqual([])

    const keepOut = [...props.map(({ rect }) => rect), layout.stairs, ...doorClearances(layout)]
    solids.forEach((item, i) => {
        const others = [...keepOut, ...solids.slice(i + 1).map(({ rect }) => rect)]
        expect(others.filter((rect) => overlaps(item.rect, rect)), JSON.stringify(item)).toEqual([])
    })
}

// findPath は着けないときも近くまでの道を返すので、move でたどって着いた位置を使う
const walkTo = (world: World, to: Point): Point =>
    findPath(world, world.start.position, to).reduce(
        (position, next) => move(world, position, { x: next.x - position.x, y: next.y - position.y }),
        world.start.position
    )

const expectReachable = ({ props, solids, world }: Setup): void => {
    const spots = [world.start.position, ...props.map(({ stand }) => stand)]
    const tooClose = solids.filter(({ rect }) => spots.some((spot) => distanceTo(rect, spot) < STAND_CLEARANCE - EPSILON))
    expect(tooClose).toEqual([])

    for (const prop of props) {
        const end = walkTo(world, prop.stand)
        expect(Math.hypot(end.x - prop.stand.x, end.y - prop.stand.y), prop.id).toBeLessThan(EPSILON)
        expect(propInReach(world, props, end)?.id).toBe(prop.id)
    }
}

const expectFilled = ({ layout, solids }: Setup): void => {
    for (const { rect, name } of layout.rooms) {
        const inRoom = itemsIn(solids, rect)
        expect(inRoom.length, name).toBeGreaterThanOrEqual(rect.w > SECTION_WIDTH ? 6 : 1)
        if (rect.w <= SECTION_WIDTH) continue

        // 境目をまたぐ家具を 2 つの区切りに数えないように、真ん中で見分ける
        const centers = inRoom.map((item) => item.rect.x + item.rect.w / 2)
        const empty = sectionsOf(rect).filter(({ x, w }) => !centers.some((center) => center >= x && center < x + w))
        expect(empty, name).toEqual([])
    }
}

type Placed = [kind: FurnitureKind, x: number, y: number, w: number, h: number, facing?: Facing]

const pots = (...corners: [x: number, y: number][]): Placed[] => corners.map(([x, y]) => ["pot", x, y, 18, 18])

// 指示書の値のうち、受付の低い棚（x 320 → 240。出口の前を空ける）と
// 灯り（y 57 → 52。壁に食い込ませない）だけを動かしてある
const PROFILE: Placed[] = [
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
    ...[102, 164].map((y): Placed => ["bench", 434, y, 82, 10]),
    ["mat", 552, 14, 80, 56],
    ["practice-wall", 552, 3, 80, 9],
    ["crate", 606, 100, 28, 28],
    ["crate", 612, 134, 22, 22],
    ["barrel", 614, 196, 20, 20],
]
const CONTACT: Placed[] = [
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
    ...[584, 624].flatMap((x) => [78, 152].map((y): Placed => ["stool", x, y, 14, 14])),
    ["bench", 742, 60, 12, 100, "left"],
    ["tool-shelf", 480, 4, 70, 16],
    ["firewood", 490, 206, 70, 18, "back"],
]
const CORRIDOR: Placed[] = [
    ["runner", 24, 17, 706, 26],
    ["bench", 448, 46, 60, 10, "back"],
    ["pot", 6, 5, 16, 16],
    ...[90, 200, 440, 620].map((x): Placed => ["lamp", x, 52, 5, 5]),
]

const placedIn = (area: Rect, items: Placed[]): Furniture[] =>
    items.map(([kind, x, y, w, h, facing = "front"]) => ({
        kind,
        rect: { x: area.x + x, y: area.y + y, w, h },
        facing,
        passable: PASSABLE_KINDS.includes(kind),
    }))

const inOrder = (items: Furniture[]): Furniture[] =>
    [...items].sort((a, b) => a.kind.localeCompare(b.kind) || a.rect.x - b.rect.x || a.rect.y - b.rect.y)

describe("buildFurniture(): real floors", () => {
    it.each(FLOOR_IDS)("gives every item of %s a known kind, a size, a facing and whether it is passable", async (id) => {
        const { furniture } = await setUpReal(id)
        expect(furniture).not.toEqual([])
        for (const { kind, rect, facing, passable } of furniture) {
            expect([...PASSABLE_KINDS, ...SOLID_KINDS]).toContain(kind)
            expect(Math.min(rect.w, rect.h), kind).toBeGreaterThan(0)
            expect(FACINGS, kind).toContain(facing)
            expect(passable, kind).toBe(PASSABLE_KINDS.includes(kind))
        }
    })

    it.each(FLOOR_IDS)("keeps the furniture of %s inside its area and off the walls, props, stairs and doors", async (id) => {
        expectPlaced(await setUpReal(id))
    })

    it.each(FLOOR_IDS)("lets the character walk to every prop of %s and reach it", async (id) => {
        expectReachable(await setUpReal(id))
    }, PATHFINDING_TIMEOUT)

    it.each(FLOOR_IDS)("puts solid furniture in every room of %s and across the wide ones", async (id) => {
        expectFilled(await setUpReal(id))
    })
})

describe("buildFurniture(): character of each floor", () => {
    it("puts a crate or a barrel in every room of b1", async () => {
        const { layout, furniture } = await setUpReal("b1")
        for (const { rect, name } of layout.rooms) expect(kindsIn(furniture, rect).join(), name).toMatch(/crate|barrel/)
    })

    it.each<[FloorId, FurnitureKind[]]>([
        ["3f", ["big-table", "tool-shelf", "crate"]],
        ["rf", ["bench", "pot"]],
    ])("puts in every room of %s: %j", async (id, kinds) => {
        const { layout, furniture } = await setUpReal(id)
        for (const { rect, name } of layout.rooms) expect(kindsIn(furniture, rect), name).toEqual(expect.arrayContaining(kinds))
    })

    it("uses the hand-made arrangement on 1f", async () => {
        const { layout, furniture } = await setUpReal("1f")
        const roomOf = (group: string): Rect => layout.rooms.find((room) => room.group === group)!.rect
        const rooms = [...placedIn(roomOf("profile"), PROFILE), ...placedIn(roomOf("contact"), CONTACT)]
        expect(inOrder(furniture)).toEqual(inOrder([...rooms, ...placedIn(layout.corridor, CORRIDOR)]))
    })

    it.each(FLOOR_IDS)("spreads the furniture of %s over both halves of its rooms wider than 80", async (id) => {
        const { layout, solids } = await setUpReal(id)
        for (const { rect, name } of layout.rooms.filter((room) => room.rect.w > 80)) {
            const centers = itemsIn(solids, rect).map((item) => item.rect.x + item.rect.w / 2 - rect.x - rect.w / 2)
            expect([Math.min(...centers) < 0, Math.max(...centers) > 0], name).toEqual([true, true])
        }
    })

    it.each(FLOOR_IDS)("turns the low shelves of %s away from the side wall they stand at", async (id) => {
        const { layout, furniture } = await setUpReal(id)
        for (const { rect: room, name } of layout.rooms) {
            const sideways = itemsIn(furniture, room).filter(({ kind, rect }) => kind === "low-shelf" && rect.h > rect.w)
            expect(sideways.filter(({ rect, facing }) => rect.x - room.x === 3 && facing !== "right"), name).toEqual([])
            expect(sideways.filter(({ rect, facing }) => room.x + room.w - rect.x - rect.w === 3 && facing !== "left"), name).toEqual([])
        }
    })

    it.each(FLOOR_IDS)("keeps the lamps of %s off the doors and the other furniture", async (id) => {
        const { layout, furniture, solids } = await setUpReal(id)
        const lamps = furniture.filter(({ kind }) => kind === "lamp")
        const others = [...layout.rooms.map(({ door }) => ({ ...door, y: door.y - 3, h: door.h + 6 })), ...solids.map(({ rect }) => rect)]
        expect(lamps.filter(({ rect }) => others.some((other) => overlaps(rect, other)))).toEqual([])
    })

    it.each(FLOOR_IDS.filter((id) => id !== "1f"))("puts only runners and lamps in the corridor of %s", async (id) => {
        const { layout, furniture } = await setUpReal(id)
        expect(new Set(kindsIn(furniture, layout.corridor))).toEqual(new Set(["runner", "lamp"]))
    })
})

describe("buildFurniture(): other paper counts", () => {
    const WIDTHS = [
        { counts: [1, 17, 43, 58, 18, 59, 42, 17, 48, 1], back: [48, 80, 184, 244, 84], front: [248, 180, 80, 204, 48] },
        { counts: [17, 42, 43, 34, 1, 60, 43, 18, 45, 1], back: [80, 180, 184, 148, 48], front: [252, 184, 84, 192, 48] },
        { counts: [5], back: [], front: [760] },
        { counts: [5, 5], back: [640], front: [760] },
    ]
    const CASES = (["b1", "2f"] as const).flatMap((floor) => WIDTHS.map((widths) => ({ floor, ...widths })))

    it.each(CASES)("fills $floor with rooms $back / $front and keeps every prop in reach", ({ floor, counts, back, front }) => {
        const result = setUp(floor, papers(floor, counts))
        const widthsOf = (row: string) => result.layout.rooms.filter((room) => room.row === row).map(({ rect }) => rect.w)
        expect({ back: widthsOf("back"), front: widthsOf("front") }).toEqual({ back, front })

        expectPlaced(result)
        expectReachable(result)
        expectFilled(result)
    }, PATHFINDING_TIMEOUT)
})

describe("buildFurniture(): notes and books on 3f", () => {
    it.each([
        [{ portfolios: 5, notes: 2 }, ["portfolios", "notes"]],
        [{ portfolios: 5, books: 3 }, ["portfolios", "books"]],
        [{ portfolios: 5, notes: 2, books: 3 }, ["portfolios", "notes", "books"]],
        // 本の紙が多いと折り返しが変わり、奥側が 2 部屋になる
        [{ portfolios: 5, notes: 1, books: 40 }, ["portfolios", "notes", "books"]],
    ])("places the furniture and keeps every bookshelf in reach: %j", (counts, rooms) => {
        const result = setUp("3f", thirdFloor(counts))
        expect(result.layout.rooms.map((room) => room.id)).toEqual(rooms)
        expect(result.props.filter((prop) => prop.kind === "bookshelf")).toHaveLength(rooms.length)

        expectPlaced(result)
        expectReachable(result)
    }, PATHFINDING_TIMEOUT)
})

describe("buildFurniture(): purity", () => {
    it("returns the same furniture whatever was built before, without modifying its input", async () => {
        const inputs = (await Promise.all(FLOOR_IDS.map(setUpReal))).map(({ layout, props }) => ({ layout, props }))
        const before = structuredClone(inputs)
        const first = inputs.map(({ layout, props }) => buildFurniture(layout, props))
        const second = inputs.toReversed().map(({ layout, props }) => buildFurniture(layout, props))
        expect(second.toReversed()).toEqual(first)
        expect(inputs).toEqual(before)
    })
})
