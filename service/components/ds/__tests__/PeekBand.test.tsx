// @vitest-environment jsdom
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { FLOORS, findFloor, findGroup, type FloorId, type GroupSlug } from "@/lib/building/floors"
import { layoutFloor, type FloorLayout, type LayoutEntry } from "@/lib/building/layout"
import { categoryOrder } from "@/lib/skills-meta"

import { PEEK_BAND_LABEL, PeekBand, PeekBandInputError } from "../PeekBand"
import { detailPeek, groupPeek, peekLine, peekMap, readPeek } from "./peek-band"
import { peekBands, precedes, render } from "./render"

/**
 * PeekBand contract tests.
 *
 * Plan: PeekBand は同期の部品で、階（floor）・分類（group）・その階の配置（layout）を props で受ける。
 *   分類のとき: その分類の部屋をすべて選んだ小さな地図（ラベルなし）、「（階の名前）› （分類の名前）」の 1 行、
 *               「（階） へ戻る」の扉と同じ階のほかの分類への扉。
 *   詳細のとき（room と title も渡す）: その部屋 1 つを選び、ラベルを 1 つ出す。1 行は「階 › 分類 ›（分野）› 題」、
 *               扉は「（分類）の一覧へ」と「（階） へ戻る」。
 *   左の小さなフロアガイドは屋根と 5 つの階。いまの階の枠は --ds-prompt。md 未満では隠し、帯は縦に並ぶ。
 *   地図は aria-hidden で、部屋のボタン・リンクを持たない。
 *
 * DOM の目印（計画で決めたもの）:
 *   帯の根: data-part="peek-band"。ガイド: data-part="peek-guide"（屋根は data-part="roof"、各階の行は data-floor）。
 *   地図は FloorMap（[data-floor][data-material]）。場所の 1 行は aria-hidden の外の <p>。扉は帯の中の a。
 *
 * Reference: order.md 受け入れ条件 AC-1〜AC-4, Issue #358
 */

vi.mock("next/link", () => ({
    default: ({ children, ...props }: any) => (
        <a data-next-link="" {...props}>
            {children}
        </a>
    ),
}))

// ---- 固定の入力 ----

const floorOf = (group: GroupSlug): FloorId => findGroup(group).floor

const papers = (group: GroupSlug, room: string, count: number): LayoutEntry[] =>
    Array.from({ length: count }, (_, i) => ({
        path: `~/${floorOf(group)}/${group}/${room}/${String(i).padStart(3, "0")}.md`,
        floor: floorOf(group),
        group,
        room,
        title: `${room} ${i}`,
    }))

// 2F はスキルの部屋が 2 つ（分類のとき全部を選ぶことを、1 つだけ選ぶ誤りと区別する）
const LAYOUTS: Record<Exclude<FloorId, "rf">, FloorLayout> = {
    b1: layoutFloor(findFloor("b1"), [
        ...papers("studies", categoryOrder[0], 3),
        ...papers("studies", categoryOrder[1], 1),
    ]),
    "1f": layoutFloor(findFloor("1f"), [...papers("profile", "profile", 2), ...papers("contact", "contact", 1)]),
    "2f": layoutFloor(findFloor("2f"), [
        ...papers("histories", "histories", 4),
        ...papers("skills", categoryOrder[0], 2),
        ...papers("skills", categoryOrder[3], 5),
    ]),
    "3f": layoutFloor(findFloor("3f"), [
        ...papers("portfolios", "portfolios", 3),
        ...papers("notes", "notes", 2),
        ...papers("books", "books", 1),
    ]),
}

const GROUP_SLUGS = FLOORS.flatMap((floor) => floor.groups.map((g) => g.slug))

const layoutOf = (slug: GroupSlug): FloorLayout => LAYOUTS[floorOf(slug) as Exclude<FloorId, "rf">]

const groupBand = (slug: GroupSlug): HTMLElement =>
    band(render(<PeekBand floor={floorOf(slug)} group={slug} layout={layoutOf(slug)} />))

function band(container: HTMLElement): HTMLElement {
    const bands = peekBands(container)
    expect(bands, "one peek band").toHaveLength(1)
    return bands[0]
}

function guide(root: Element): HTMLElement {
    const found = root.querySelectorAll<HTMLElement>('[data-part="peek-guide"]')
    expect(found, "one floor guide").toHaveLength(1)
    return found[0]
}

const guideRows = (root: Element): HTMLElement[] =>
    Array.from(guide(root).querySelectorAll<HTMLElement>("[data-floor]"))

const has = (el: Element, cls: string): boolean => el.classList.contains(cls)

const SKILLS_LANGUAGE = categoryOrder[0]

describe("PeekBand on a group page", () => {
    it("selects every room of the group, shows no labels, the floor title and the group name, and the doors", () => {
        const layout = LAYOUTS["2f"]
        expect(layout.rooms.filter((room) => room.group === "skills").length, "two skills rooms").toBe(2)
        expect(readPeek(groupBand("skills"))).toEqual(groupPeek("skills", layout))
    })

    it("writes the place as in the goal's example", () => {
        expect(peekLine(groupBand("skills")).textContent).toBe("2F 経歴・業務の技術 › スキル")
    })

    it.each(GROUP_SLUGS)("draws the %s group from the definitions", (slug) => {
        expect(readPeek(groupBand(slug))).toEqual(groupPeek(slug, layoutOf(slug)))
    })

    it("has no door to the group itself", () => {
        const hrefs = readPeek(groupBand("skills")).doors.map(([, href]) => href)
        expect(hrefs).not.toContain(findGroup("skills").url)
        expect(hrefs).toContain(findGroup("histories").url)
        expect(hrefs).toContain(findFloor("2f").url)
    })

    it.each<[string, GroupSlug[], Array<[string, string]>]>([
        ["neither has a paper", [], []],
        ["only notes has papers", ["notes"], [["ノート", "/3f/notes"]]],
        ["only books has papers", ["books"], [["本棚", "/3f/books"]]],
        ["both have papers", ["notes", "books"], [["ノート", "/3f/notes"], ["本棚", "/3f/books"]]],
    ])("has the doors to notes and books on 3F only with papers: %s", (_, slugs, added) => {
        const layout = layoutFloor(findFloor("3f"), [
            ...papers("portfolios", "portfolios", 3),
            ...slugs.flatMap((slug) => papers(slug, slug, 2)),
        ])
        const root = band(render(<PeekBand floor="3f" group="portfolios" layout={layout} />))
        expect(readPeek(root).doors).toEqual([["3F へ戻る", "/3f"], ...added])
    })

    it("keeps the door to the contact, which has no papers", () => {
        const layout = layoutFloor(findFloor("1f"), papers("profile", "profile", 2))
        const root = band(render(<PeekBand floor="1f" group="profile" layout={layout} />))
        expect(readPeek(root).doors).toEqual([["1F へ戻る", "/1f"], ["連絡先", "/1f/contact"]])
    })

    it("uses the small doors", () => {
        for (const a of Array.from(groupBand("skills").querySelectorAll("a"))) {
            const frames = [a, ...Array.from(a.querySelectorAll("*"))].filter((el) => has(el, "border-ds-door"))
            expect(frames, a.textContent ?? "").toHaveLength(1)
            expect(a.querySelector(".border-ds-door-lg"), a.textContent ?? "").toBeNull()
        }
    })
})

describe("PeekBand on a detail page", () => {
    it("selects only the room of the skill, labels it and writes the path with the category", () => {
        const layout = LAYOUTS["2f"]
        const root = band(
            render(<PeekBand floor="2f" group="skills" layout={layout} room={SKILLS_LANGUAGE} title="TypeScript" />),
        )
        expect(readPeek(root)).toEqual(detailPeek("skills", layout, SKILLS_LANGUAGE, "TypeScript"))
        expect(readPeek(root).line).toBe("2F › スキル › プログラミング言語 › TypeScript")
        expect(readPeek(root).doors).toEqual([
            ["スキルの一覧へ", findGroup("skills").url],
            ["2F へ戻る", findFloor("2f").url],
        ])
    })

    it("writes the portfolio path without a category", () => {
        const layout = LAYOUTS["3f"]
        const root = band(
            render(<PeekBand floor="3f" group="portfolios" layout={layout} room="portfolios" title="ClimbInsight" />),
        )
        expect(readPeek(root)).toEqual(detailPeek("portfolios", layout, "portfolios", "ClimbInsight"))
        expect(readPeek(root).line).toBe("3F › ポートフォリオ › ClimbInsight")
    })

    it("selects the category room of a study on B1", () => {
        const layout = LAYOUTS.b1
        const room = categoryOrder[1]
        const root = band(render(<PeekBand floor="b1" group="studies" layout={layout} room={room} title="Rust" />))
        expect(readPeek(root)).toEqual(detailPeek("studies", layout, room, "Rust"))
    })

    it("shows the one label on every width", () => {
        const root = band(
            render(<PeekBand floor="2f" group="skills" layout={LAYOUTS["2f"]} room={SKILLS_LANGUAGE} title="TypeScript" />),
        )
        const labels = Array.from(peekMap(root).querySelectorAll('[data-part="label"]'))
        expect(labels).toHaveLength(1)
        expect(has(labels[0], "hidden"), "not hidden below md").toBe(false)
    })
})

describe("PeekBand floor guide", () => {
    it("draws a roof above the five floors, from the rooftop down to B1", () => {
        const root = groupBand("skills")
        const roofs = guide(root).querySelectorAll('[data-part="roof"]')
        expect(roofs).toHaveLength(1)
        const rows = guideRows(root)
        expect(rows.map((row) => row.getAttribute("data-floor"))).toEqual([...FLOORS].reverse().map((f) => f.id))
        for (const row of rows) {
            const floor = findFloor(row.getAttribute("data-floor") as FloorId)
            expect(row.textContent, floor.id).toContain(floor.label)
        }
        expect(precedes(roofs[0], rows[0]), "roof first").toBe(true)
    })

    it.each(["b1", "1f", "2f", "3f"] as const)("frames only the current floor %s with the prompt color", (id) => {
        const slug = findFloor(id).groups[0].slug
        for (const row of guideRows(groupBand(slug))) {
            const current = row.getAttribute("data-floor") === id
            expect(has(row, "border-ds-prompt"), `${row.getAttribute("data-floor")} prompt frame`).toBe(current)
            expect(has(row, "border-ds-border-strong"), `${row.getAttribute("data-floor")} strong border`).toBe(!current)
        }
    })

    it("gives B1 the stone fill when it is not the current floor", () => {
        const b1 = guideRows(groupBand("skills")).find((row) => row.getAttribute("data-floor") === "b1")!
        expect(has(b1, "bg-ds-map-stone")).toBe(true)
    })

    it("hides the guide below md and from assistive technology", () => {
        const el = guide(groupBand("skills"))
        expect(has(el, "hidden"), "hidden below md").toBe(true)
        expect(
            Array.from(el.classList).some((cls) => /^md:(flex|block|grid|inline-flex)$/.test(cls)),
            "shown from md",
        ).toBe(true)
        expect(el.getAttribute("aria-hidden")).toBe("true")
        expect(el.querySelectorAll("button, a")).toHaveLength(0)
    })
})

describe("PeekBand on narrow and wide screens", () => {
    it("stacks the map, the line and the doors below md and lays them in a row from md", () => {
        const root = groupBand("skills")
        expect(has(root, "flex-col"), "column below md").toBe(true)
        expect(has(root, "md:flex-row"), "row from md").toBe(true)
        expect(precedes(peekMap(root), peekLine(root)), "map before the line").toBe(true)
        const doors = Array.from(root.querySelectorAll("a"))
        expect(doors.length).toBeGreaterThan(0)
        expect(precedes(peekLine(root), doors[0]), "line before the doors").toBe(true)
    })

    it("draws a single band with a single map, switching only at md", () => {
        const container = render(<PeekBand floor="2f" group="skills" layout={LAYOUTS["2f"]} />)
        const root = band(container)
        expect(root.querySelectorAll("[data-floor][data-material]")).toHaveLength(1)
        const classes = [root, ...Array.from(root.querySelectorAll("*"))].flatMap((el) => Array.from(el.classList))
        expect(classes.filter((cls) => /^(sm|lg|xl|2xl):|\[@media|min-\[|max-\[/.test(cls))).toEqual([])
    })
})

describe("PeekBand accessibility", () => {
    it("hides the small map from assistive technology and gives it no buttons or links", () => {
        const root = groupBand("skills")
        const map = peekMap(root)
        expect(map.getAttribute("aria-hidden")).toBe("true")
        expect(map.querySelectorAll("button, a")).toHaveLength(0)
        expect(root.querySelectorAll("button")).toHaveLength(0)
    })

    it("draws the map at the small width", () => {
        const map = peekMap(groupBand("skills"))
        expect(has(map, "max-w-ds-map-small")).toBe(true)
        expect(has(map, "md:max-w-ds-map")).toBe(false)
    })

    it("is a navigation landmark named by PEEK_BAND_LABEL", () => {
        const detail = band(
            render(<PeekBand floor="3f" group="portfolios" layout={LAYOUTS["3f"]} room="portfolios" title="ClimbInsight" />),
        )
        for (const root of [groupBand("skills"), detail]) {
            expect(root.tagName).toBe("NAV")
            expect(root.getAttribute("aria-label")).toBe(PEEK_BAND_LABEL)
        }
    })

    it("has no links besides the doors, and reads the place as text outside aria-hidden", () => {
        const root = groupBand("skills")
        expect(root.querySelectorAll("a")).toHaveLength(groupPeek("skills", LAYOUTS["2f"]).doors.length)
        const line = peekLine(root)
        expect(line.closest('[aria-hidden="true"]')).toBeNull()
    })
})

describe("PeekBand decoration", () => {
    it("adds no icons, rounded corners, shadows or translucency around the map", () => {
        const root = groupBand("skills").cloneNode(true) as HTMLElement
        root.querySelectorAll("[data-floor][data-material]").forEach((map) => map.remove())
        expect(root.querySelector('svg:not([data-part="planks"])'), "no icons").toBeNull()
        expect(root.querySelector("img"), "no images").toBeNull()
        const banned = [root, ...Array.from(root.querySelectorAll("*"))]
            .flatMap((el) => Array.from(el.classList))
            .filter((c) => /rounded|shadow|gradient|backdrop|opacity|animate|\/\d+$/.test(c))
        expect(banned).toEqual([])
    })
})

describe("PeekBand input", () => {
    it("rejects a group that is not on the floor", () => {
        expect(() => renderToStaticMarkup(<PeekBand floor="2f" group="profile" layout={LAYOUTS["2f"]} />)).toThrow(
            PeekBandInputError,
        )
    })

    it("rejects a layout of another floor", () => {
        expect(() => renderToStaticMarkup(<PeekBand floor="2f" group="skills" layout={LAYOUTS["1f"]} />)).toThrow(
            PeekBandInputError,
        )
    })

    it("rejects a room that is not in the layout", () => {
        expect(() =>
            renderToStaticMarkup(
                <PeekBand floor="2f" group="skills" layout={LAYOUTS["2f"]} room="no-such-room" title="x" />,
            ),
        ).toThrow(PeekBandInputError)
    })

    it("rejects a room of another group", () => {
        expect(() =>
            renderToStaticMarkup(
                <PeekBand floor="2f" group="histories" layout={LAYOUTS["2f"]} room={SKILLS_LANGUAGE} title="x" />,
            ),
        ).toThrow(PeekBandInputError)
    })

    it("names the error PeekBandInputError", () => {
        const error = new PeekBandInputError("x")
        expect(error).toBeInstanceOf(Error)
        expect(error.name).toBe("PeekBandInputError")
    })
})
