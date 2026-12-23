import { describe, expect, it, vi } from "vitest"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, findFloor, type FloorId } from "@/lib/building/floors"
import { layoutFloor, type Point } from "@/lib/building/layout"
import { buildFurniture } from "@/lib/walk/furniture"
import { press, step, type Walker } from "@/lib/walk/motion"
import { buildProps, type Prop } from "@/lib/walk/props"
import { buildWorld, findPath, isBlocked, type World } from "@/lib/walk/world"

/**
 * step / press contract tests. Reference: order.md AC-1〜AC-5, Issue #413
 *
 * vitest では getSkills() が [] を返すため、world.test.ts と同じく、本物の md を読む関数に置き換える。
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

const FLOOR_IDS = FLOORS.map((floor) => floor.id)
const PATHFINDING_TIMEOUT = 30_000
const SPEED = 130
const TICK = 0.05
const NO_KEYS: ReadonlySet<string> = new Set()

const setUp = async (id: FloorId) => {
    const entries = (await getEntries()).filter((entry) => entry.floor === id)
    const layout = layoutFloor(findFloor(id), entries)
    const props = buildProps(layout, entries)
    const solids = buildFurniture(layout, props).filter((item) => !item.passable)
    const world = buildWorld(layout, [...props, ...solids].map(({ rect }) => rect))
    return { layout, props, world }
}

const standing = (position: Point, facing: Point = { x: 0, y: 1 }): Walker => ({ position, facing, path: [], goal: null, walked: 0 })
const centerOf = ({ rect: { x, y, w, h } }: Prop): Point => ({ x: x + w / 2, y: y + h / 2 })
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)
const angleBetween = (a: Point, b: Point): number => Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y))
const towards = (from: Point, to: Point): Point => ({ x: (to.x - from.x) / distance(from, to), y: (to.y - from.y) / distance(from, to) })

const run = (world: World, from: Walker, { seconds = 20, tick = TICK, keys = NO_KEYS } = {}) => {
    const trail = [from]
    const arrivals: { prop: Prop; at: Walker }[] = []
    for (let left = Math.ceil(seconds / tick); left > 0; left--) {
        const { walker, arrived } = step(world, trail.at(-1)!, keys, tick)
        trail.push(walker)
        if (arrived) arrivals.push({ prop: arrived, at: walker })
    }
    return { trail, arrivals, end: trail.at(-1)! }
}

describe("step(): keys", () => {
    const D = Math.SQRT1_2
    it.each<[string, number, number]>([
        ["ArrowUp", -D, -D],
        ["KeyW", -D, -D],
        ["ArrowDown", D, D],
        ["KeyS", D, D],
        ["ArrowRight", D, -D],
        ["KeyD", D, -D],
        ["ArrowLeft", -D, D],
        ["KeyA", -D, D],
        ["ArrowUp ArrowRight", 0, -1],
        ["KeyW ArrowLeft", -1, 0],
        ["ArrowDown KeyD", 1, 0],
        ["KeyS KeyA", 0, 1],
        ["ArrowUp KeyW", -D, -D],
        ["ArrowUp KeyW KeyD", 0, -1],
        ["ArrowUp KeyS", 0, 0],
        ["ArrowLeft ArrowRight", 0, 0],
        ["KeyW ArrowDown ArrowRight", D, -D],
        ["KeyE", 0, 0],
    ])("moves with %s at 130 a second in its direction", async (codes, x, y) => {
        const { world } = await setUp("1f")
        const from = standing({ x: 300, y: 260 })
        const { position } = step(world, from, new Set(codes.split(" ")), TICK).walker
        expect(position.x - 300).toBeCloseTo(x * SPEED * TICK, 6)
        expect(position.y - 260).toBeCloseTo(y * SPEED * TICK, 6)
    })

    it.each<[string, Point, string, { x: number; y: number }]>([
        ["a wall", { x: 300, y: 260 }, "KeyS KeyA", { x: 300, y: 279 }],
        ["furniture", { x: 478, y: 250 }, "KeyS KeyA", { x: 478, y: 268 }],
        ["the stairs", { x: 700, y: 260 }, "KeyW KeyD", { x: 700, y: 238 }],
        // x = 366〜394 の扉にかからない所で滑らせる
        ["a wall, sliding along it", { x: 200, y: 260 }, "KeyS", { x: 200 + SPEED * Math.SQRT1_2, y: 279 }],
    ])("stops at %s", async (_, from, codes, end) => {
        const { world } = await setUp("1f")
        const { trail, end: { position } } = run(world, standing(from), { seconds: 1, keys: new Set(codes.split(" ")) })
        expect(trail.filter((walker) => isBlocked(world, walker.position))).toEqual([])
        expect(position.x).toBeCloseTo(end.x, 3)
        expect(Math.abs(position.y - end.y)).toBeLessThanOrEqual(3)
    })

    it("turns to the way it walks at 12 rad a second, by the shorter side", async () => {
        const { world } = await setUp("1f")
        const axes = [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }]
        const codes = ["KeyS KeyA", "KeyS KeyD", "KeyW KeyD", "KeyW KeyA"]
        for (const [i, way] of axes.entries()) {
            for (const facing of [axes[(i + 1) % 4], axes[(i + 3) % 4]]) {
                const { trail } = run(world, standing({ x: 300, y: 260 }, facing), { seconds: 3 * TICK, keys: new Set(codes[i].split(" ")) })
                expect(angleBetween(trail[1].facing, way)).toBeCloseTo(Math.PI / 2 - 12 * TICK, 6)
                expect(Math.hypot(trail[1].facing.x, trail[1].facing.y)).toBeCloseTo(1, 6)
                expect(angleBetween(trail[3].facing, way)).toBeCloseTo(0, 6)
            }
        }
    })
})

// 経路の探索は重いので、階ごとに 1 回だけにして、2 つの間隔で使い回す
const routes = new Map<FloorId, ReturnType<typeof routesOf>>()
const routesOf = async (id: FloorId) => {
    const { world, props } = await setUp(id)
    const from = standing(world.start.position)
    const stands = props.map(({ id: name, stand }) => ({
        name,
        stand,
        path: findPath(world, world.start.position, stand),
        pressed: press(world, props, from, stand),
    }))
    return { world, stands }
}

describe("press(): floor", () => {
    const CASES = FLOOR_IDS.flatMap((id) => [1 / 60, TICK].map((tick) => ({ id, tick })))
    it.each(CASES)("walks to every stand of $id over the exact corners by $tick", async ({ id, tick }) => {
        if (!routes.has(id)) routes.set(id, routesOf(id))
        const { world, stands } = await routes.get(id)!
        for (const { name, stand, path, pressed } of stands) {
            const { trail, end, arrivals } = run(world, pressed, { tick })
            const positions = trail.map(({ position }) => position)
            const visited = path.map((corner) => positions.findIndex(({ x, y }) => x === corner.x && y === corner.y))
            expect(visited, name).not.toContain(-1)
            expect(visited, name).toEqual([...visited].sort((a, b) => a - b))
            expect(end.position, name).toEqual(stand)
            const strides = positions.slice(1).map((position, i) => distance(positions[i], position))
            expect(Math.max(...strides), name).toBeLessThanOrEqual(SPEED * tick + 1e-6)
            expect(arrivals, name).toEqual([])
        }
    }, PATHFINDING_TIMEOUT)
})

describe("press(): props", () => {
    it.each(FLOOR_IDS)("walks to every prop of %s, faces it and tells it once", async (id) => {
        const { world, props } = await setUp(id)
        for (const prop of props) {
            const { arrivals, end } = run(world, press(world, props, standing(world.start.position), centerOf(prop)))
            expect(arrivals.map((arrival) => arrival.prop.id)).toEqual([prop.id])
            const [{ at }] = arrivals
            expect(at.position, prop.id).toEqual(prop.stand)
            expect(angleBetween(at.facing, towards(prop.stand, centerOf(prop))), prop.id).toBeCloseTo(0, 6)
            expect([end.position, end.facing], prop.id).toEqual([at.position, at.facing])
        }
    }, PATHFINDING_TIMEOUT)

    it("turns at 6 rad a second before it tells a prop it already stands at", async () => {
        const { world, props } = await setUp("1f")
        const desk = props.find(({ kind }) => kind === "desk")!
        const { trail, arrivals } = run(world, press(world, props, standing(desk.stand, { x: 1, y: 0 }), centerOf(desk)))
        expect(angleBetween(trail[1].facing, { x: 0, y: -1 })).toBeCloseTo(Math.PI / 2 - 6 * TICK, 6)
        expect(trail.filter(({ position }) => distance(position, desk.stand) > 0)).toEqual([])
        expect(arrivals.map(({ prop }) => prop.id)).toEqual([desk.id])
        expect(angleBetween(arrivals[0].at.facing, { x: 0, y: -1 })).toBeCloseTo(0, 6)
    })

    it("takes a press within 4 of a prop as the prop, and not further", async () => {
        const { world, props } = await setUp("1f")
        const { id, rect } = props.find(({ kind }) => kind === "desk")!
        const told = (gap: number) => {
            const point = { x: rect.x + rect.w / 2, y: rect.y + rect.h + gap }
            return run(world, press(world, props, standing(world.start.position), point)).arrivals.map(({ prop }) => prop.id)
        }
        expect([told(3.9), told(4.1)]).toEqual([[id], []])
    })
})

describe("press(): walls", () => {
    // 3F と屋上の奥の列には、廊下との間の壁が無い
    it.each(["b1", "1f", "2f"] as const)("stays in the corridor of %s when its far wall is pressed from there", async (id) => {
        const { layout: { corridor, stairs }, world, props } = await setUp(id)
        const walls = world.walls.filter(({ rect }) => rect.w > rect.h && rect.y + rect.h / 2 === corridor.y)
        expect(walls).not.toEqual([])
        const xs = walls.flatMap(({ rect }) => Array.from({ length: Math.ceil(rect.w / 15) }, (_, i) => rect.x + 0.5 + i * 15))
        // 左の端は外壁の中で押せず、階段の縁は階段を押したことになる
        for (const x of [18, ...xs].filter((value) => value > 3 && value < stairs.x - 4)) {
            // 廊下側の面と、壁の上面
            for (const y of [corridor.y + 3, corridor.y]) {
                const { path } = press(world, props, standing(world.start.position), { x, y })
                expect(path.filter((point) => point.y < corridor.y + 3), `(${x}, ${y})`).toEqual([])
                // 鉢や案内人の PC をよけても、押した所のすぐ前で止まる
                expect(distance(path.at(-1)!, { x, y: corridor.y + 3 }), `(${x}, ${y})`).toBeLessThan(36)
            }
        }
    }, PATHFINDING_TIMEOUT)

    it("walks to the foot of the +x face of a wall beside a door", async () => {
        const { world, props } = await setUp("1f")
        const pieces = world.walls.filter(({ rect }) => world.doors.some((door) => rect.x + rect.w === door.x && rect.y === door.y))
        expect(pieces).toHaveLength(2) // 奥の列と手前の列
        for (const { rect } of pieces) {
            const point = { x: rect.x + rect.w, y: rect.y + rect.h / 2 }
            const { path } = press(world, props, standing(world.start.position), point)
            expect(path.at(-1), `${rect.y}`).toEqual({ x: point.x + 8, y: point.y })
        }
    }, PATHFINDING_TIMEOUT)

    it("walks to the near side (+x) when the top of a wall between rooms is pressed", async () => {
        const { layout: { corridor }, world, props } = await setUp("2f")
        const partitions = world.walls.filter(({ rect }) => rect.w < rect.h && rect.x > 0 && rect.x + rect.w < 760 && rect.y < corridor.y)
        expect(partitions).not.toEqual([])
        for (const { rect } of partitions) {
            const { path } = press(world, props, standing(world.start.position), { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 })
            expect(path.at(-1)!.x, `${rect.x}`).toBeGreaterThan(rect.x + rect.w)
        }
    }, PATHFINDING_TIMEOUT)

    it("stays on the near side when furniture covers the foot of a wall between rooms", async () => {
        const { layout: { corridor }, world, props } = await setUp("2f")
        const tops = world.walls
            .filter(({ rect }) => rect.w < rect.h && rect.x > 0 && rect.x + rect.w < 760 && rect.y > corridor.y)
            .flatMap(({ rect }) =>
                Array.from({ length: Math.floor(rect.h / 8) }, (_, i) => ({ side: rect.x + rect.w, x: rect.x + rect.w / 2, y: rect.y + 4 + i * 8 }))
            )
        // 物の近くは、物を押したことになる
        const nearProp = ({ x, y }: Point) =>
            props.some(({ rect }) => x > rect.x - 4 && x < rect.x + rect.w + 4 && y > rect.y - 4 && y < rect.y + rect.h + 4)
        const covered = tops.filter((top) => isBlocked(world, { x: top.side + 8, y: top.y }) && !nearProp(top))
        expect(covered).not.toEqual([])
        for (const { side, x, y } of covered) {
            const { path } = press(world, props, standing(world.start.position), { x, y })
            expect(path.at(-1)!.x, `(${x}, ${y})`).toBeGreaterThan(side)
        }
    }, PATHFINDING_TIMEOUT)
})

describe("purity", () => {
    it("does not modify its input and returns the same result for the same input", async () => {
        const { world, props } = await setUp("1f")
        const walker = press(world, props, standing(world.start.position), centerOf(props[0]))
        const before = structuredClone({ world, props, walker })
        const once = () => [press(world, props, walker, { x: 18, y: 233 }), step(world, walker, NO_KEYS, TICK), step(world, walker, new Set(["KeyA"]), TICK)]
        expect(once()).toEqual(once())
        expect({ world, props, walker }).toEqual(before)
    })
})
