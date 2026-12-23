import { describe, expect, it, vi } from "vitest"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, findFloor, type FloorId } from "@/lib/building/floors"
import { layoutFloor, type FloorLayout, type LayoutEntry, type Point, type Rect } from "@/lib/building/layout"
import { categoryOrder } from "@/lib/skills-meta"
import { buildWorld, findPath, isBlocked, move, type World } from "@/lib/walk/world"

/**
 * buildWorld / isBlocked / move / findPath contract tests. Reference: order.md AC-1〜AC-7, Issue #408
 *
 * vitest では getSkills() が [] を返すため、searches-real-data.test.ts と同じく、本物の md を読む関数に置き換える。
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

const RADIUS = 8
const STEP = 3
const CELL = 8
const EPSILON = 1e-6
// 外壁の内面（線から 3）に半径 8 を足した、中心が動ける範囲
const INSIDE = { left: 11, right: 749, top: 11, bottom: 509 }
const FLOOR_IDS = FLOORS.map((floor) => floor.id)
const WALLED_FLOOR_IDS = FLOOR_IDS.filter((id) => id !== "rf")

const realLayout = async (id: FloorId): Promise<FloorLayout> => {
    const entries = await getEntries()
    const layout = layoutFloor(findFloor(id), entries.filter((entry) => entry.floor === id))
    expect(layout.rooms).not.toEqual([])
    return layout
}

// B1 の分野に、順番に counts[i] 枚ずつ紙を置く
const studies = (counts: number[]): LayoutEntry[] =>
    counts.flatMap((count, i) =>
        Array.from({ length: count }, (_, n) => ({
            path: `~/b1/studies/${categoryOrder[i]}/${n}.md`,
            floor: "b1" as const,
            group: "studies" as const,
            room: categoryOrder[i],
            title: `${categoryOrder[i]} ${n}`,
        }))
    )

const centerOf = (rect: Rect): Point => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 })
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

// isBlocked の誤りを見逃さないよう、当たりは壁と物の矩形からの距離で独立に確かめる
const hitsSolid = (world: World, point: Point): boolean =>
    [...world.walls.map((wall) => wall.rect), ...world.obstacles].some((rect) => {
        const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.w))
        const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.h))
        return Math.hypot(dx, dy) < RADIUS - EPSILON
    })

const expectStandable = (world: World, point: Point, label: string): void => {
    expect(hitsSolid(world, point), label).toBe(false)
    expectBetween(point.x, INSIDE.left, INSIDE.right, label)
    expectBetween(point.y, INSIDE.top, INSIDE.bottom, label)
}

const expectBetween = (value: number, min: number, max: number, label?: string): void => {
    expect(value, label).toBeGreaterThanOrEqual(min - EPSILON)
    expect(value, label).toBeLessThanOrEqual(max + EPSILON)
}

const expectAt = (actual: Point, expected: Point): void => {
    expect(distance(actual, expected), JSON.stringify({ actual, expected })).toBeLessThan(EPSILON)
}

// 返した点を順に結ぶ線がぶつからず、move で同じ点をたどれることを確かめ、着いた位置を返す
const walk = (world: World, from: Point, to: Point): Point =>
    findPath(world, from, to).reduce((position, next) => {
        const steps = Math.max(1, Math.ceil(distance(position, next) / STEP))
        for (let i = 0; i <= steps; i++) {
            const x = position.x + (next.x - position.x) * (i / steps)
            const y = position.y + (next.y - position.y) * (i / steps)
            expectStandable(world, { x, y }, `(${x}, ${y}) on the way to (${to.x}, ${to.y})`)
        }
        const moved = move(world, position, { x: next.x - position.x, y: next.y - position.y })
        expectAt(moved, next)
        return moved
    }, from)

// 1 フレームずつ歩くように、角まで決まった歩幅で move を繰り返す
const follow = (world: World, from: Point, path: Point[], stride: number): Point =>
    path.reduce((start, corner) => {
        let position = start
        for (let left = Math.ceil(distance(start, corner) / stride); left > 0; left--) {
            const ratio = Math.min(1, stride / distance(position, corner))
            position = move(world, position, { x: (corner.x - position.x) * ratio, y: (corner.y - position.y) * ratio })
        }
        return position
    }, from)

const expectRoundTrip = (world: World, target: Point): void => {
    expectAt(walk(world, world.start.position, target), target)
    expectAt(walk(world, target, world.start.position), world.start.position)
}

// 壁の線の位置。薄い方の向きで縦か横かを決める
const lineOf = ({ rect }: World["walls"][number]): Partial<Point> =>
    rect.w < rect.h ? { x: centerOf(rect).x } : { y: centerOf(rect).y }

describe("buildWorld()", () => {
    it.each(FLOOR_IDS)("builds the size, the walls, the doors and the obstacles of %s", async (id) => {
        const layout = await realLayout(id)
        const world = buildWorld(layout)

        expect(world.building).toEqual(layout.building)
        expect(world.obstacles).toEqual([layout.stairs])
        expect(world.doors).toEqual(id === "rf" ? [] : layout.rooms.map((room) => room.door))
        expect(world.walls.every(({ rect }) => Math.min(rect.w, rect.h) === 6)).toBe(true)
    })

    it.each(FLOOR_IDS)("marks only the outer walls on x = 0 and y = 0 of %s as far", async (id) => {
        const { walls } = buildWorld(await realLayout(id))
        const isOnFarLine = (wall: World["walls"][number]) => Object.values(lineOf(wall))[0] === 0
        expect(walls.filter(isOnFarLine).map(lineOf)).toEqual(expect.arrayContaining([{ x: 0 }, { y: 0 }]))
        expect(walls.filter(isOnFarLine)).toHaveLength(2)
        expect(walls.filter((wall) => wall.isFarOuterWall)).toEqual(walls.filter(isOnFarLine))
    })

    it.each(WALLED_FLOOR_IDS)("walls the rooms of %s and opens them only at their doors", async (id) => {
        const layout = await realLayout(id)
        const world = buildWorld(layout)

        for (const { rect, door, name } of layout.rooms) {
            const { x, y } = centerOf(door)
            const besideDoor = [door.x - 1, door.x + door.w + 1].map((x) => ({ x, y }))
            // 仕切りが途中で切れていないことも見るため、真ん中のほかに両端の近く（隣の壁に当たらない 15 内側）を確かめる
            const sides = [rect.x, rect.x + rect.w].flatMap((x) =>
                [rect.y + 15, centerOf(rect).y, rect.y + rect.h - 15].map((y) => ({ x, y }))
            )
            expect(isBlocked(world, { x, y }), name).toBe(false)
            expect([...besideDoor, ...sides].map((point) => isBlocked(world, point)), name).toEqual(Array(8).fill(true))
        }
    })

    it("leaves only the edge of the building on the rooftop", async () => {
        const { walls } = buildWorld(await realLayout("rf"))
        expect(walls).toHaveLength(4)
        expect(walls.map(lineOf)).toEqual(expect.arrayContaining([{ x: 0 }, { y: 0 }, { x: 760 }, { y: 520 }]))
    })

    it.each(FLOOR_IDS)("starts in the corridor of %s without touching anything", async (id) => {
        const layout = await realLayout(id)
        const world = buildWorld(layout)
        const { position, facing } = world.start

        expectStandable(world, position, "start")
        expect(isBlocked(world, position)).toBe(false)
        expectBetween(position.y, layout.corridor.y, layout.corridor.y + layout.corridor.h)
        if (layout.ground) {
            const { entrance } = layout.ground
            expect(facing).toEqual({ x: -1, y: 0 })
            // 閉じた扉に隠れないように、扉から離れて始まる
            expect(position).toEqual({ x: 717, y: 260 })
            expectBetween(position.y, entrance.y, entrance.y + entrance.h)
        } else {
            expect(facing).toEqual({ x: 0, y: 1 })
            expectBetween(position.x, layout.stairs.x, layout.stairs.x + layout.stairs.w)
            expect(position).toEqual({ x: 700, y: 260 })
        }
    })
})

describe("walking on the real data", () => {
    it.each(FLOOR_IDS)("reaches every room of %s from the start and comes back", async (id) => {
        const layout = await realLayout(id)
        const world = buildWorld(layout)
        for (const room of layout.rooms) expectRoundTrip(world, centerOf(room.rect))
    }, 30_000)

    it.each(FLOOR_IDS)("does not get stuck on %s when it follows a path in small steps", async (id) => {
        const layout = await realLayout(id)
        const world = buildWorld(layout)
        for (const { rect, name } of layout.rooms) {
            const target = { x: rect.x + rect.w * 0.25, y: rect.y + rect.h * 0.2 }
            const path = findPath(world, world.start.position, target)
            expectAt(path[path.length - 1], target)
            for (const stride of [1.7, 4.1]) {
                expect(distance(follow(world, world.start.position, path, stride), target), `${name} by ${stride}`).toBeLessThan(0.01)
            }
        }
    })

    it.each(FLOOR_IDS)("returns only the corners of the way to the rooms of %s", async (id) => {
        const layout = await realLayout(id)
        const world = buildWorld(layout)
        const isInSight = (from: Point, to: Point): boolean => {
            const steps = Math.ceil(distance(from, to) / STEP)
            return Array.from({ length: steps }, (_, i) => (i + 1) / steps).every(
                (ratio) => !hitsSolid(world, { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio })
            )
        }
        for (const { rect, name } of layout.rooms) {
            const points = [world.start.position, ...findPath(world, world.start.position, centerOf(rect))]
            points.slice(2).forEach((point, i) => expect(isInSight(points[i], point), name).toBe(false))
        }
    })

    it.each(["3f", "rf"] as const)("walks from the corridor into the back of %s, which has no rooms", async (id) => {
        const world = buildWorld(await realLayout(id))
        expectRoundTrip(world, { x: 100, y: 100 })
    })
})

describe("walls, stairs and closed doors", () => {
    it.each(FLOOR_IDS)("never leaves the building or ends in a wall of %s with a very long move", async (id) => {
        const layout = await realLayout(id)
        const world = buildWorld(layout)
        const origins = [world.start.position, ...layout.rooms.map((room) => centerOf(room.rect))]
        const angles = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8)
        for (const [from, angle] of origins.flatMap((from) => angles.map((angle) => [from, angle] as const))) {
            const end = move(world, from, { x: Math.cos(angle) * 2000, y: Math.sin(angle) * 2000 })
            expectStandable(world, end, `from (${from.x}, ${from.y}) at ${angle}`)
        }
    })

    it.each(WALLED_FLOOR_IDS)("stays in the room of %s when moving far sideways", async (id) => {
        const layout = await realLayout(id)
        const world = buildWorld(layout)
        for (const { rect } of layout.rooms) {
            const left = move(world, centerOf(rect), { x: -2000, y: 0 })
            const right = move(world, centerOf(rect), { x: 2000, y: 0 })
            expectBetween(left.x, rect.x + 11, rect.x + 11 + STEP)
            expectBetween(right.x, rect.x + rect.w - 11 - STEP, rect.x + rect.w - 11)
        }
    })

    it.each(FLOOR_IDS)("does not walk into the stairs of %s", async (id) => {
        const world = buildWorld(await realLayout(id))
        const end = move(world, { x: 700, y: 260 }, { x: 0, y: -1000 })
        expect(end.x).toBe(700)
        expectBetween(end.y, 238, 238 + STEP)
    })

    it("keeps the entrance of 1F closed", async () => {
        const world = buildWorld(await realLayout("1f"))
        const end = move(world, world.start.position, { x: 1000, y: 0 })
        expectBetween(end.x, INSIDE.right - STEP, INSIDE.right)
    })

    it.each(["1f", "rf"] as const)("keeps the doors on the front outer wall of %s closed", async (id) => {
        const layout = await realLayout(id)
        const world = buildWorld(layout)
        const doors = layout.ground ? [layout.ground.exit] : layout.rooms.map((room) => room.outsideDoor!)
        for (const door of doors) {
            const end = move(world, { x: centerOf(door).x, y: 480 }, { x: 0, y: 1000 })
            expectBetween(end.y, INSIDE.bottom - STEP, INSIDE.bottom)
        }
    })
})

describe("move()", () => {
    it("moves by the whole delta when nothing is in the way", async () => {
        const world = buildWorld(await realLayout("1f"))
        expectAt(move(world, { x: 300, y: 260 }, { x: -50, y: 10 }), { x: 250, y: 270 })
        expect(move(world, { x: 300, y: 260 }, { x: 0, y: 0 })).toEqual({ x: 300, y: 260 })
    })

    it.each([
        ["goes on until it is within one step of the wall in front", 0],
        ["slides along a wall across the way", -100],
    ])("%s", async (_, x) => {
        const world = buildWorld(await realLayout("1f"))
        const end = move(world, { x: 300, y: 260 }, { x, y: 100 })
        expect(end.x).toBeCloseTo(300 + x, 6)
        expectBetween(end.y, 279 - STEP, 279)
    })

    it("goes through a door along its edge with a rounding error in its position", async () => {
        const layout = await realLayout("b1")
        const world = buildWorld(layout)
        const { door } = layout.rooms.find((room) => room.row === "back")!
        const from = { x: door.x + RADIUS - 2e-13, y: 260 }
        expect(move(world, from, { x: 0, y: -45 }).y).toBeCloseTo(215, 6)
    })

    it("slides along a wall at its side", async () => {
        const world = buildWorld(await realLayout("1f"))
        const alongOuterWall = move(world, { x: 30, y: 400 }, { x: -100, y: 60 })
        expectBetween(alongOuterWall.x, INSIDE.left, INSIDE.left + STEP)
        expect(alongOuterWall.y).toBeCloseTo(460, 6)
    })
})

describe("findPath()", () => {
    it("returns only the destination when it is in sight", async () => {
        const world = buildWorld(await realLayout("1f"))
        expect(findPath(world, world.start.position, { x: 300, y: 260 })).toEqual([{ x: 300, y: 260 }])
    })

    it.each([
        ["in the stairs", { x: 700, y: 100 }],
        ["in a wall", { x: 200, y: 230 }],
        ["to the right of the building", { x: 900, y: 260 }],
        ["in front of the building", { x: 380, y: 700 }],
    ])("ends at the closest grid point when the destination is %s", async (_, target) => {
        const world = buildWorld(await realLayout("1f"))
        // 1F の空いている格子点には、開始位置からすべて歩いて着ける
        const columns = world.building.w / CELL + 1
        const rows = world.building.h / CELL + 1
        const grid = Array.from({ length: columns * rows }, (_, i) => ({ x: (i % columns) * CELL, y: Math.floor(i / columns) * CELL }))
        const free = grid.filter((point) => !hitsSolid(world, point))
        const closest = Math.min(...free.map((point) => distance(point, target)))

        const end = walk(world, world.start.position, target)
        expect(distance(end, target)).toBeCloseTo(closest, 6)
        expect(findPath(world, end, target)).toEqual([])
    })

    it("returns an empty path when it is already there", async () => {
        const world = buildWorld(await realLayout("1f"))
        expect(findPath(world, world.start.position, { ...world.start.position })).toEqual([])
        // どの格子点よりも目的地に近い位置からは、離れる向きに動かさない
        expect(findPath(world, { x: 749, y: 260 }, { x: 900, y: 260 })).toEqual([])
    })
})

describe("rooms as narrow as 48", () => {
    it.each([[[1, 60, 1, 60]], [[60, 1, 60, 1]]])("goes in and out through the door with papers %j", (counts) => {
        const layout = layoutFloor(findFloor("b1"), studies(counts))
        const narrow = layout.rooms.filter((room) => room.rect.w === 48)
        expect(narrow.map((room) => room.row)).toEqual(["back", "front"])

        const world = buildWorld(layout)
        for (const room of narrow) expectRoundTrip(world, centerOf(room.rect))
    })
})

describe("obstacles given from outside", () => {
    // 3F の奥は部屋が無いので、外壁から階段まで（または廊下の手前の壁まで）を塞いで通り道を 1 つだけ空ける
    const rowWithGap = (gap: number): Rect[] => [{ x: 3, y: 100, w: gap - 3, h: 20 }, { x: gap + 28, y: 100, w: 637 - (gap + 28), h: 20 }]
    const columnWithGap = (gap: number): Rect[] => [{ x: 300, y: 3, w: 20, h: gap - 3 }, { x: 300, y: gap + 28, w: 20, h: 287 - (gap + 28) }]
    const beyond: Point = { x: 100, y: 50 }

    it("goes around a crate that stops a straight move", async () => {
        const layout = await realLayout("1f")
        const crate: Rect = { x: 500, y: 233, w: 8, h: 20 }
        const world = buildWorld(layout, [crate])
        const { position } = world.start
        const target = { x: 300, y: position.y }

        expect(world.obstacles).toEqual([layout.stairs, crate])
        // 木箱の角に円で当たるので、止まる x は右端 508 に半径を足した 516 より手前になることがある
        expectBetween(move(world, position, { x: target.x - position.x, y: 0 }).x, 508, 516 + STEP)
        expectAt(walk(world, position, target), target)
    })

    it.each([0, 1, 2, 3, 4, 5, 6, 7])("passes a gap of 28 shifted by %i from the grid", async (shift) => {
        const layout = await realLayout("3f")
        expectRoundTrip(buildWorld(layout, rowWithGap(296 + shift)), beyond)
        expectRoundTrip(buildWorld(layout, columnWithGap(96 + shift)), beyond)
    })

    it("does not take a way that move can slide along as a straight line", async () => {
        const world = buildWorld(await realLayout("3f"), [{ x: 100, y: 100, w: 8, h: 8 }])
        const [from, to] = [{ x: 70, y: 80 }, { x: 140, y: 130 }]
        expectAt(move(world, from, { x: 70, y: 50 }), to)
        expectAt(walk(world, from, to), to)
    })

    it("stops on the near side when there is no gap", async () => {
        const world = buildWorld(await realLayout("3f"), [{ x: 3, y: 100, w: 634, h: 20 }])
        expect(walk(world, world.start.position, beyond).y).toBe(128)
        expectBetween(move(world, { x: 100, y: 200 }, { x: 0, y: -1000 }).y, 128, 128 + STEP)
    })
})

describe("purity", () => {
    it("does not modify its input and returns the same result for the same input", async () => {
        const layout = await realLayout("2f")
        const obstacles: Rect[] = [{ x: 400, y: 233, w: 8, h: 20 }]
        const world = buildWorld(layout, obstacles)
        const from = world.start.position
        const before = structuredClone({ layout, obstacles, world })
        const run = () => ({
            world: buildWorld(layout, obstacles),
            path: findPath(world, from, centerOf(layout.rooms[0].rect)),
            moved: move(world, from, { x: -500, y: 30 }),
        })

        expect(run()).toEqual(run())
        expect({ layout, obstacles, world }).toEqual(before)
    })
})
