import { describe, expect, it, vi } from "vitest"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, findFloor, type FloorId } from "@/lib/building/floors"
import { layoutFloor, type Point, type Rect } from "@/lib/building/layout"
import { buildFurniture } from "@/lib/walk/furniture"
import { look, press, step, type View, type Walker } from "@/lib/walk/motion"
import { buildProps, type Prop, type PropKind } from "@/lib/walk/props"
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

const standing = (position: Point, facing: Point = { x: 0, y: 1 }): Walker => ({ position, facing, path: [], goal: null, walked: 0, pitch: 0, aimed: false })
const centerOf = ({ rect: { x, y, w, h } }: Prop): Point => ({ x: x + w / 2, y: y + h / 2 })
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)
const angleBetween = (a: Point, b: Point): number => Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y))
const towards = (from: Point, to: Point): Point => ({ x: (to.x - from.x) / distance(from, to), y: (to.y - from.y) / distance(from, to) })

const run = (world: World, from: Walker, { seconds = 20, tick = TICK, keys = NO_KEYS, view = "above" as View, looking = false } = {}) => {
    const trail = [from]
    const arrivals: { prop: Prop; at: Walker }[] = []
    for (let left = Math.ceil(seconds / tick); left > 0; left--) {
        const { walker, arrived } = step(world, trail.at(-1)!, keys, tick, view, looking)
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

    it.each<[string, Point, string, { x: number; y: number }, View?]>([
        ["a wall", { x: 300, y: 260 }, "KeyS KeyA", { x: 300, y: 279 }],
        ["furniture", { x: 478, y: 250 }, "KeyS KeyA", { x: 478, y: 268 }],
        ["the stairs", { x: 700, y: 260 }, "KeyW KeyD", { x: 700, y: 238 }],
        // x = 366〜394 の扉にかからない所で滑らせる
        ["a wall, sliding along it", { x: 200, y: 260 }, "KeyS", { x: 200 + SPEED * Math.SQRT1_2, y: 279 }],
        ["a wall inside", { x: 300, y: 260 }, "KeyW", { x: 300, y: 279 }, "inside"],
        ["furniture inside", { x: 478, y: 250 }, "ArrowUp", { x: 478, y: 268 }, "inside"],
    ])("stops at %s", async (_, from, codes, end, view) => {
        const { world } = await setUp("1f")
        const { trail, end: { position } } = run(world, standing(from), { seconds: 1, keys: new Set(codes.split(" ")), view })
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

// 一人称で物に着いて見る高さ
const LOOK_AT: Record<PropKind, number> = { desk: 26, reception: 28, bookshelf: 32, frame: 38, "guide-pc": 34, stairs: 40, entrance: 42, board: 28 }
const pitchTo = (prop: Prop) => Math.atan2(LOOK_AT[prop.kind] - 50, distance(prop.stand, centerOf(prop)))

describe("press(): props", () => {
    const CASES = FLOOR_IDS.flatMap((id) => (["above", "inside"] as const).map((view) => ({ id, view })))
    it.each(CASES)("walks to every prop of $id, faces it and tells it once ($view)", async ({ id, view }) => {
        const { world, props } = await setUp(id)
        for (const prop of props) {
            const { arrivals, end } = run(world, press(world, props, standing(world.start.position), centerOf(prop), view), { view })
            expect(arrivals.map((arrival) => arrival.prop.id)).toEqual([prop.id])
            const [{ at }] = arrivals
            expect(at.position, prop.id).toEqual(prop.stand)
            expect(angleBetween(at.facing, towards(prop.stand, centerOf(prop))), prop.id).toBeCloseTo(0, 6)
            expect(at.pitch, prop.id).toBeCloseTo(view === "inside" ? pitchTo(prop) : 0, 2)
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

// 向きと、そのときの右
const SIDES: [string, Point, Point][] = [
    ["back", { x: 0, y: -1 }, { x: 1, y: 0 }],
    ["right", { x: 1, y: 0 }, { x: 0, y: 1 }],
    ["front", { x: 0, y: 1 }, { x: -1, y: 0 }],
    ["left", { x: -1, y: 0 }, { x: 0, y: -1 }],
]
const HERE: Point = { x: 300, y: 260 }
const expectAt = (actual: Point, { x, y }: Point, message?: string) => expect(actual, message).toEqual({ x: expect.closeTo(x, 6), y: expect.closeTo(y, 6) })
// a を along、b を aside だけ足した点
const mix = (a: Point, along: number, b: Point, aside: number): Point => ({ x: a.x * along + b.x * aside, y: a.y * along + b.y * aside })

describe("inside: keys", () => {
    const D = Math.SQRT1_2
    it.each(SIDES)("walks ahead, back and sideways without turning when it faces %s", async (_, facing, right) => {
        const { world } = await setUp("1f")
        const from = { ...standing(HERE, facing), path: [{ x: 200, y: 260 }] }
        const cases: [string, number, number][] = [
            ["ArrowUp", 1, 0], ["KeyW", 1, 0], ["ArrowDown", -1, 0], ["KeyS", -1, 0], ["KeyD", 0, 1], ["KeyA", 0, -1],
            ["KeyW KeyD", D, D], ["ArrowDown KeyA", -D, -D], ["KeyW ArrowUp KeyA", D, -D], ["KeyW KeyS", 0, 0],
        ]
        for (const [codes, ahead, aside] of cases) {
            const { walker } = step(world, from, new Set(codes.split(" ")), TICK, "inside")
            expectAt(walker.position, mix(HERE, 1, mix(facing, ahead, right, aside), SPEED * TICK), codes)
            expect([walker.facing, walker.path], codes).toEqual([facing, []])
        }
    })

    it.each(SIDES)("turns at 2.4 rad a second by the arrows when it faces %s", async (_, facing, right) => {
        const { world } = await setUp("1f")
        const press = (...codes: string[]) => step(world, standing(HERE, facing), new Set(codes), TICK, "inside").walker
        expectAt(press("ArrowRight").facing, mix(facing, Math.cos(2.4 * TICK), right, Math.sin(2.4 * TICK)))
        expectAt(press("ArrowLeft").facing, mix(facing, Math.cos(2.4 * TICK), right, -Math.sin(2.4 * TICK)))
        expect(press("ArrowRight").position).toEqual(HERE)
        expect(distance(press("KeyW", "KeyD", "ArrowRight").position, HERE)).toBeCloseTo(SPEED * TICK, 6)
    })
})

describe("look()", () => {
    it.each(SIDES)("drags the view by 0.005 rad a pixel, up to 1.1 rad up and down, when it faces %s", (_, facing, right) => {
        const from = standing(HERE, facing)
        expectAt(look(from, 100, 0).facing, mix(facing, Math.cos(0.5), right, -Math.sin(0.5)))
        expect([100, -100, 1000, -1000].map((dy) => look(from, 0, dy).pitch)).toEqual([expect.closeTo(0.5, 6), expect.closeTo(-0.5, 6), 1.1, -1.1])
        expect(look(from, 100, 100).position).toEqual(HERE)
    })
})

describe("inside: press()", () => {
    it("turns to its way at 3.2 rad a second, but not while it looks around", async () => {
        const { world, props } = await setUp("1f")
        const pressed = press(world, props, standing(HERE, { x: 0, y: -1 }), { x: 200, y: 260 }, "inside")
        const free = step(world, pressed, NO_KEYS, TICK, "inside").walker
        expect(angleBetween(free.facing, { x: -1, y: 0 })).toBeCloseTo(Math.PI / 2 - 3.2 * TICK, 6)
        const looking = step(world, pressed, NO_KEYS, TICK, "inside", true).walker
        expect([looking.position, looking.facing]).toEqual([free.position, pressed.facing])
    })

    it("tells a prop only after it has turned both ways, and not while it looks around", async () => {
        const { world, props } = await setUp("1f")
        const desk = props.find(({ kind }) => kind === "desk")!
        const at = (facing: Point, pitch: number) => press(world, props, { ...standing(desk.stand, facing), pitch }, centerOf(desk), "inside")
        const from = at({ x: 1, y: 0 }, 1)
        const { trail } = run(world, from, { seconds: TICK, view: "inside" })
        expect(angleBetween(trail[1].facing, { x: 0, y: -1 })).toBeCloseTo(Math.PI / 2 - 6 * TICK, 6)
        expect(trail[1].pitch).toBeCloseTo(1 + (pitchTo(desk) - 1) * 8 * TICK, 6)
        // 横だけ、縦だけが先に合う場合
        for (const walker of [at({ x: 0, y: -1 }, 1), at({ x: 0, y: 1 }, pitchTo(desk))]) {
            const { arrivals } = run(world, walker, { view: "inside" })
            expect(arrivals).toHaveLength(1)
            expect(angleBetween(arrivals[0].at.facing, { x: 0, y: -1 })).toBeCloseTo(0, 6)
            expect(arrivals[0].at.pitch).toBeCloseTo(pitchTo(desk), 2)
        }
        const held = run(world, from, { view: "inside", looking: true })
        expect([held.arrivals, held.end.facing, held.end.pitch]).toEqual([[], from.facing, 1])
        expect(run(world, held.end, { view: "inside" }).arrivals).toHaveLength(1)
    })

    it("levels the view again when it walks away from a prop, but not one that was dragged", async () => {
        const { world, props } = await setUp("1f")
        const desk = props.find(({ kind }) => kind === "desk")!
        const seen = run(world, press(world, props, standing(desk.stand), centerOf(desk), "inside"), { view: "inside" }).end
        expect(seen.pitch).toBeCloseTo(pitchTo(desk), 2)
        const turned = run(world, seen, { seconds: 1, keys: new Set(["ArrowRight"]), view: "inside" }).end
        expect(turned.pitch).toBe(seen.pitch) // その場で横を向く間は、見ている高さを変えない
        const first = step(world, seen, new Set(["KeyS"]), TICK, "inside").walker
        expect(first.pitch).toBeCloseTo(seen.pitch * (1 - 8 * TICK), 6)
        const pressed = press(world, props, seen, { x: 200, y: 260 }, "inside")
        for (const { end } of [run(world, seen, { seconds: 1, keys: new Set(["KeyS"]), view: "inside" }), run(world, pressed, { view: "inside" })]) {
            expect(end.pitch).toBe(0)
        }
        const dragged = look(seen, 0, 20)
        expect(run(world, dragged, { seconds: 1, keys: new Set(["KeyS"]), view: "inside" }).end.pitch).toBe(dragged.pitch)
    })

    it.each(["b1", "1f", "2f", "3f"] as const)("walks to the foot of the pressed side of every wall of %s", async (id) => {
        const { layout: { rooms, corridor }, world, props } = await setUp(id)
        const inRect = ({ x, y, w, h }: Rect, point: Point, margin = 0) =>
            point.x >= x - margin && point.x <= x + w + margin && point.y >= y - margin && point.y <= y + h + margin
        const areaOf = (point: Point) => [corridor, ...rooms.map(({ rect }) => rect)].findIndex((rect) => inRect(rect, point))
        const walls = [...world.walls.map(({ rect }) => rect), ...world.doors]
        const faces = walls.flatMap(({ x, y, w, h }) =>
            SIDES.flatMap(([, away]) => {
                const length = away.x ? h : w
                const pointAt = (at: number): Point => (away.x ? { x: away.x > 0 ? x + w : x, y: y + at } : { x: x + at, y: away.y > 0 ? y + h : y })
                // 角の近くと真ん中と、足元が家具でふさがる所。面の端は隣の面でもあるので除く
                const blocked = Array.from({ length: Math.ceil(length / 8) }, (_, i) => i * 8 + 2).filter((at) => isBlocked(world, mix(pointAt(at), 1, away, 8)))
                return [4, 12, length / 2, ...blocked].filter((at) => at < length - 1).map((at) => ({ away, point: pointAt(at) }))
            })
        )
        // 3F の奥の列には部屋が無い。階段との間の壁の角は、階段の余白に入る
        const corners = id === "3f" ? [] : [
            { away: { x: 0, y: 1 }, point: { x: 636.5, y: 3 } },
            { away: { x: 0, y: -1 }, point: { x: 636.5, y: corridor.y - 3 } },
        ]
        // 外の面・ほかの壁や階段に付いた面は除く。物を押したことになるのは、面の前と同じ所から調べる物の近くだけ
        const seen = [...faces, ...corners].filter(({ point, away }) => {
            const front = mix(point, 1, away, 1)
            const area = areaOf(front)
            const onProp = props.some(({ rect, stand }) => inRect(rect, point, 4) && areaOf(stand) === area)
            return area >= 0 && ![...walls, world.obstacles[0]].some((rect) => inRect(rect, front)) && !onProp
        })
        if (id !== "3f") {
            expect(seen).toEqual(expect.arrayContaining(corners))
            expect(seen.some(({ point, away }) => point.x === 637 && away.x === -1)).toBe(true)
        }
        expect(new Set(seen.map(({ away }) => `${away.x},${away.y}`)).size).toBe(4)
        for (const { point, away } of seen) {
            const foot = mix(point, 1, away, 8)
            // 押せるのは見えている面なので、同じ部屋の中から押す
            const from = props.find(({ stand }) => areaOf(stand) === areaOf(foot))?.stand ?? world.start.position
            const { path, goal } = press(world, props, standing(from), point, "inside")
            const name = JSON.stringify({ point, away })
            expect(goal, name).toBeNull()
            const end = path.at(-1) ?? from
            expect(areaOf(end), name).toBe(areaOf(foot))
            if (!isBlocked(world, foot) && distance(end, foot) > 0) expect(end, name).toEqual(findPath(world, from, foot).at(-1) ?? from)
        }
    }, PATHFINDING_TIMEOUT)
})

describe("inside: press() on a prop by a wall", () => {
    const at = (kind: PropKind, y: number) => (props: readonly Prop[]): Point => ({ x: centerOf(props.find((prop) => prop.kind === kind)!).x, y })

    it.each<[string, PropKind, (props: readonly Prop[]) => Point, View?]>([
        ["the foot of the stairs from the corridor", "stairs", () => ({ x: 638, y: 233 })],
        ["the far wall behind the stairs", "stairs", () => ({ x: 700, y: 3 })],
        ["the far wall by the corner of the stairs", "stairs", () => ({ x: 645, y: 3 })],
        ["the wall behind the bookshelf", "bookshelf", at("bookshelf", 3)],
        ["the wall behind the frame", "frame", at("frame", 3)],
        ["the wall behind the guide PC", "guide-pc", () => ({ x: 577, y: 233 })],
        ["the entrance door", "entrance", () => ({ x: 757, y: 260 })],
        ["the top of the wall by the stairs, from above", "stairs", () => ({ x: 638, y: 115 }), "above"],
    ])("means the prop at %s", async (_, kind, point, view = "inside") => {
        const { world, props } = await setUp("1f")
        expect(press(world, props, standing(world.start.position), point(props), view).goal?.kind).toBe(kind)
    }, PATHFINDING_TIMEOUT)
})

describe("purity", () => {
    it("does not modify its input and returns the same result for the same input", async () => {
        const { world, props } = await setUp("1f")
        const walker = press(world, props, standing(world.start.position), centerOf(props[0]))
        const before = structuredClone({ world, props, walker })
        const once = () => [press(world, props, walker, { x: 18, y: 233 }), step(world, walker, NO_KEYS, TICK), step(world, walker, new Set(["KeyA"]), TICK), look(walker, 30, 30),
            press(world, props, walker, { x: 18, y: 233 }, "inside"), step(world, walker, NO_KEYS, TICK, "inside"), step(world, walker, new Set(["KeyA"]), TICK, "inside")]
        expect(once()).toEqual(once())
        expect({ world, props, walker }).toEqual(before)
    })
})
