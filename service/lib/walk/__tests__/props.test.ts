import fs from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import { SOCIAL_LINKS } from "@/lib/constants"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, findFloor, type FloorId, type GroupSlug } from "@/lib/building/floors"
import { buildGuideFloorData, type GuideEntry } from "@/lib/building/guide"
import { layoutFloor, type Point, type Rect, type RoomLayout } from "@/lib/building/layout"
import { categoryOrder } from "@/lib/skills-meta"
import { buildProps, propInReach, PropsInputError, type Prop, type PropKind } from "@/lib/walk/props"
import { buildWorld, findPath, isBlocked, move, type World } from "@/lib/walk/world"

/**
 * buildProps / propInReach contract tests. Reference: order.md AC-1〜AC-7, Issue #409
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

const FLOOR_IDS = FLOORS.map((floor) => floor.id)
const EPSILON = 1e-6
const DOORWAY_DEPTH = 24 // 扉の前後に空いているべき奥行

const setUp = (id: FloorId, entries: GuideEntry[]) => {
    const layout = layoutFloor(findFloor(id), entries)
    const props = buildProps(layout, entries)
    // 階の物も含めて、すべての物をぶつかる物として渡す
    return { entries, layout, props, world: buildWorld(layout, props.map((prop) => prop.rect)) }
}

const setUpReal = async (id: FloorId) => {
    const entries = (await getEntries()).filter((entry) => entry.floor === id)
    expect(entries).not.toEqual([])
    return setUp(id, entries)
}

const contains = (outer: Rect, inner: Rect): boolean =>
    inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const propsIn = (props: Prop[], room: RoomLayout): Prop[] => props.filter((prop) => contains(room.rect, prop.rect))

const only = (props: Prop[], kind: PropKind): Prop => {
    const found = props.filter((prop) => prop.kind === kind)
    expect(found, kind).toHaveLength(1)
    return found[0]
}

const kindsFor = ({ group }: RoomLayout): PropKind[] => {
    if (group === null) return ["board"]
    if (group === "profile") return ["desk", "bookshelf", "frame"]
    return group === "contact" ? ["reception"] : ["bookshelf"]
}

const sorted = <T>(items: T[]): T[] => [...items].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))

// findPath は着けないときも近くまでの道を返すので、move でたどって着いた位置を目的地と比べる
const expectReachable = (world: World, to: Point, label: string): void => {
    const end = findPath(world, world.start.position, to).reduce(
        (position, next) => move(world, position, { x: next.x - position.x, y: next.y - position.y }),
        world.start.position
    )
    expect(Math.hypot(end.x - to.x, end.y - to.y), label).toBeLessThan(EPSILON)
}

// 真ん中に物があるときは、手前へずらして空いている所を探す
const freeSpotNearCenter = (world: World, { rect, name }: RoomLayout): Point => {
    const spot = [0, 8, 16, 24]
        .map((shift) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 + shift }))
        .find((point) => !isBlocked(world, point))
    if (!spot) throw new Error(`No free spot near the center of ${name}`)
    return spot
}

const profilePaper = (file: string): GuideEntry => ({
    path: `~/1f/profile/${file}`,
    floor: "1f",
    group: "profile",
    room: "profile",
    title: file,
    excerpt: `about ${file}`,
    href: "/1f/profile",
})

// B1 の分野に、順番に counts[i] 枚ずつ紙を置く
const studies = (counts: number[]): GuideEntry[] =>
    counts.flatMap((count, i) =>
        Array.from({ length: count }, (_, n) => ({
            path: `~/b1/studies/${categoryOrder[i]}/${n}.md`,
            floor: "b1" as const,
            group: "studies" as const,
            room: categoryOrder[i],
            title: `${categoryOrder[i]} ${n}`,
            excerpt: `paper ${n}`,
            href: `/b1/studies/${n}`,
        }))
    )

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

describe("buildProps(): kinds and papers", () => {
    it.each(FLOOR_IDS)("gives every prop of %s its own id", async (id) => {
        const { props } = await setUpReal(id)
        expect(new Set(props.map((prop) => prop.id)).size).toBe(props.length)
    })

    it.each(FLOOR_IDS)("puts the props of each room, the stairs and the ground floor props on %s", async (id) => {
        const { layout, props } = await setUpReal(id)
        for (const room of layout.rooms) {
            expect(sorted(propsIn(props, room).map((prop) => prop.kind)), room.name).toEqual(sorted(kindsFor(room)))
        }
        const floorKinds: PropKind[] = id === "1f" ? ["stairs", "guide-pc", "entrance"] : ["stairs"]
        const expected = [...layout.rooms.flatMap(kindsFor), ...floorKinds]
        expect(sorted(props.map((prop) => prop.kind))).toEqual(sorted(expected))
    })

    it.each(FLOOR_IDS.filter((id) => id !== "rf"))("puts every paper of %s in exactly one prop", async (id) => {
        const { entries, props } = await setUpReal(id)
        const expected = entries.map(({ title, excerpt, href }) => ({ title, line: excerpt, href }))
        expect(sorted(props.flatMap((prop) => prop.papers))).toEqual(sorted(expected))
    })

    it("shows the rooftop papers only as the links of the boards", async () => {
        const { entries, props } = await setUpReal("rf")
        expect(props.flatMap((prop) => prop.papers)).toEqual([])
        expect(sorted(props.flatMap((prop) => prop.link?.href ?? []))).toEqual(sorted(entries.map((entry) => entry.href)))
    })

    it("divides the profile papers by where they are kept, not by their file names", () => {
        const files = ["README.md", "interests/01-a.md", "certs/01-interests.md"]
        const { props } = setUp("1f", files.map(profilePaper))
        const titles = (["desk", "bookshelf", "frame"] as const).map((kind) => only(props, kind).papers.map((paper) => paper.title))
        expect(titles).toEqual(files.map((file) => [file]))
    })

    it("rejects a profile paper kept in an unknown place", () => {
        const entries = [profilePaper("README.md"), profilePaper("other/README.md")]
        const layout = layoutFloor(findFloor("1f"), entries)
        expect(() => buildProps(layout, entries)).toThrow(PropsInputError)
    })
})

describe("buildProps(): texts and links", () => {
    it.each(FLOOR_IDS)("takes the texts, the links and the papers of the rooms of %s from the guide data", async (id) => {
        const { entries, layout, props } = await setUpReal(id)
        const guide = buildGuideFloorData(layout, entries)
        layout.rooms.forEach((room, i) => {
            const { name, description, link, papers } = guide.rooms[i]
            const own = propsIn(props, room)
            const lines = own.flatMap((prop) => prop.papers.map(({ title, line }) => ({ title, line })))
            expect(sorted(lines), room.name).toEqual(sorted(papers))
            for (const prop of own) expect(prop.link).toEqual(link)
            if (room.group !== "profile") expect(own[0]).toMatchObject({ name, description })
        })
    })

    it("names the props of 1F that the guide data does not have", async () => {
        const { props } = await setUpReal("1f")
        const { description, url } = findFloor("1f")
        expect(only(props, "desk")).toMatchObject({ name: "机: 自己紹介", description: "机の上に、自己紹介の紙が置いてあります。" })
        expect(only(props, "bookshelf")).toMatchObject({ name: "本棚: 関心", description: "変わらず持ち続けている関心の本が並んでいます。" })
        expect(only(props, "frame")).toMatchObject({ name: "額: 資格", description: "取得した資格の額が、壁に掛かっています。" })
        expect(only(props, "entrance")).toMatchObject({ name: "入口の扉", description: "外へ出る扉です。", link: null })
        const link = { label: "攻略本で見る", href: url, external: false }
        expect(only(props, "guide-pc")).toMatchObject({ name: "案内人の PC", description, link })
    })

    it.each(FLOOR_IDS)("describes the stairs of %s without a link", async (id) => {
        const { props } = await setUpReal(id)
        expect(only(props, "stairs")).toMatchObject({ name: "階段", description: "ほかの階へ続く階段です。", link: null })
    })

    it("does not write the descriptions of the definitions again", () => {
        const source = fs.readFileSync(path.resolve(__dirname, "../props.ts"), "utf-8")
        const defined = [
            ...FLOORS.map((floor) => floor.description),
            ...FLOORS.flatMap((floor) => floor.groups.flatMap((group) => group.roomDescription ?? [])),
            ...SOCIAL_LINKS.map((link) => link.description),
        ]
        for (const text of defined) expect(source, text).not.toContain(text)
    })
})

describe("buildProps(): places", () => {
    it("places the props of 1F", async () => {
        const { layout, props } = await setUpReal("1f")
        const places = Object.fromEntries(props.map(({ kind, rect, stand }) => [kind, { rect, stand }]))
        expect(places).toEqual({
            desk: { rect: { x: 290, y: 90, w: 60, h: 28 }, stand: { x: 320, y: 134 } },
            bookshelf: { rect: { x: 105, y: 3, w: 110, h: 14 }, stand: { x: 160, y: 33 } },
            frame: { rect: { x: 425, y: 3, w: 110, h: 4 }, stand: { x: 480, y: 23 } },
            reception: { rect: { x: 320, y: 390, w: 120, h: 24 }, stand: { x: 380, y: 374 } },
            "guide-pc": { rect: { x: 560, y: 233, w: 34, h: 14 }, stand: { x: 577, y: 263 } },
            stairs: { rect: layout.stairs, stand: { x: 700, y: 246 } },
            entrance: { rect: layout.ground?.entrance, stand: { x: 741, y: 260 } },
        })
    })

    it.each(["b1", "2f", "3f", "rf"] as const)("places the bookshelves or the boards of %s by the row of the room", async (id) => {
        const { layout, props } = await setUpReal(id)
        for (const room of layout.rooms) {
            const { x, y, w } = room.rect
            const center = x + w / 2
            const length = Math.min(110, w - 16)
            const back = { rect: { x: center - length / 2, y: 3, w: length, h: 14 }, stand: { x: center, y: 33 } }
            const front = { rect: { x: x + 3, y: 350, w: 14, h: 110 }, stand: { x: x + 33, y: 405 } }
            const board = { rect: { x: center - 30, y: y + 110, w: 60, h: 6 }, stand: { x: center, y: y + 132 } }
            const expected = id === "rf" ? board : room.row === "back" ? back : front
            expect(propsIn(props, room)[0], room.name).toMatchObject(expected)
        }
    })

    it.each(FLOOR_IDS)("keeps the props of %s apart from each other, the walls and the doorways", async (id) => {
        const { layout, props, world } = await setUpReal(id)
        const doorways = layout.rooms.map(({ door }) => ({ ...door, y: door.y - DOORWAY_DEPTH, h: door.h + DOORWAY_DEPTH * 2 }))
        props.forEach((prop, i) => {
            const others = props.slice(i + 1).map((other) => other.rect)
            expect([...others, ...doorways].filter((rect) => overlaps(prop.rect, rect)), prop.name).toEqual([])
        })
        for (const prop of layout.rooms.flatMap((room) => propsIn(props, room))) {
            expect(world.walls.filter((wall) => overlaps(prop.rect, wall.rect)), prop.name).toEqual([])
        }
    })

    it.each(FLOOR_IDS)("lets the character walk to every prop and every room of %s", async (id) => {
        const { layout, props, world } = await setUpReal(id)
        for (const prop of props) {
            expectReachable(world, prop.stand, prop.name)
            expect(propInReach(world, props, prop.stand)?.id).toBe(prop.id)
        }
        for (const room of layout.rooms) expectReachable(world, freeSpotNearCenter(world, room), room.name)
    }, 30_000) // 部屋の多い階の経路探索は、負荷が高いと既定の 5 秒を超える

    it.each([[[1, 60, 1, 60]], [[60, 1, 60, 1]]])("fits a bookshelf in rooms as narrow as 48 with papers %j", (counts) => {
        const { layout, props, world } = setUp("b1", studies(counts))
        const narrow = layout.rooms.filter((room) => room.rect.w === 48)
        expect(narrow.map((room) => room.row)).toEqual(["back", "front"])

        for (const room of narrow) {
            const shelf = only(propsIn(props, room), "bookshelf")
            expect(Math.min(shelf.rect.w, shelf.rect.h)).toBeGreaterThan(0)
            expect(world.walls.filter((wall) => overlaps(shelf.rect, wall.rect))).toEqual([])
            expectReachable(world, shelf.stand, room.name)
            expect(propInReach(world, props, shelf.stand)?.id).toBe(shelf.id)
        }
    })
})

describe("buildProps(): notes and books on 3f", () => {
    it.each([
        [{ portfolios: 5 }, ["作ったもの"]],
        [{ portfolios: 5, notes: 2 }, ["作ったもの", "ノート"]],
        [{ portfolios: 5, books: 3 }, ["作ったもの", "書庫"]],
        [{ portfolios: 5, notes: 2, books: 3 }, ["作ったもの", "ノート", "書庫"]],
    ])("puts a bookshelf only in the rooms with papers, all within reach: %j", (counts, names) => {
        const { layout, props, world } = setUp("3f", thirdFloor(counts))
        expect(layout.rooms.map((room) => room.name)).toEqual(names)
        expect(sorted(props.map((prop) => prop.kind))).toEqual(sorted(["stairs", ...names.map(() => "bookshelf")]))
        for (const room of layout.rooms) {
            const shelf = only(propsIn(props, room), "bookshelf")
            expect(shelf.name).toBe(room.name)
            expect(shelf.papers).toHaveLength(room.count)
            expectReachable(world, shelf.stand, room.name)
            expect(propInReach(world, props, shelf.stand)?.id).toBe(shelf.id)
        }
    })
})

describe("propInReach()", () => {
    it.each([
        ["the stairs exactly 30 away", "2f", { x: 700, y: 260 }, "stairs"],
        ["nothing just over 30 away", "2f", { x: 700, y: 260.5 }, null],
        ["the stairs within 30 of their corner", "2f", { x: 620, y: 252 }, "stairs"],
        ["nothing over 30 from a corner", "2f", { x: 618, y: 252 }, null],
        ["the closer one of the entrance and the stairs", "1f", { x: 741, y: 260 }, "entrance"],
        ["the stairs even where the entrance has the closer stand", "1f", { x: 730, y: 250 }, "stairs"],
        ["the reception from behind", "1f", { x: 380, y: 430 }, "reception"],
        ["the bookshelf from its side", "3f", { x: 12, y: 335 }, "bookshelf"],
        ["nothing through the wall of the corridor", "1f", { x: 577, y: 219 }, null],
    ] as const)("returns %s", async (_, id, at, kind) => {
        const { props, world } = await setUpReal(id)
        expect(propInReach(world, props, at)?.kind ?? null).toBe(kind)
    })

    it("returns the board on the rooftop from behind", async () => {
        const { layout, props, world } = await setUpReal("rf")
        const [room] = layout.rooms
        const at = { x: room.rect.x + room.rect.w / 2, y: 388 }
        expect(propInReach(world, props, at)?.id).toBe(only(propsIn(props, room), "board").id)
    })

    it("returns a prop on this side even when one behind the wall is closer", async () => {
        const { props, world } = await setUpReal("1f")
        const crate: Prop = { ...only(props, "desk"), id: "crate", rect: { x: 540, y: 180, w: 20, h: 20 }, stand: { x: 550, y: 216 } }
        expect(propInReach(world, [...props, crate], { x: 577, y: 219 })?.id).toBe("crate")
    })
})

describe("purity", () => {
    it("does not modify its input and returns the same result for the same input", async () => {
        const { entries, layout, props, world } = await setUpReal("1f")
        const before = structuredClone({ entries, layout, props, world })
        const run = () => ({ props: buildProps(layout, entries), found: propInReach(world, props, world.start.position) })
        expect(run()).toEqual(run())
        expect({ entries, layout, props, world }).toEqual(before)
    })
})
