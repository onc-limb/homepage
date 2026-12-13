import fs from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"

import type { Entry } from "@/lib/building/entries"
import { findFloor, findGroup, toVirtualPath, type FloorId, type GroupSlug } from "@/lib/building/floors"
import { buildGuideFloorData, composeGuide, type GuideFocus, type GuidePlace } from "@/lib/building/guide"
import { layoutFloor } from "@/lib/building/layout"
import { runSearches, type SearchResult } from "@/lib/building/searches"

import { guidePcProps } from "../guide-pc-props"

/**
 * guidePcProps contract tests (the props of the guide PC, shared by the info center and the floor pages).
 *
 * PR #383 レビュー 16: InfoCenter と FloorView は GuidePc の props を同じ 1 つの関数から作り、違いは引数で渡す。
 *   - rooms: 階のページでは、別の階へ行く項目（上の階・下の階）はその階のページへのリンク（href）。案内所では押すと階を選ぶ
 *   - onSelect(id): 同じ階の中の項目は { floor, focus }、別の階の項目は { floor: その階, focus: 階 } を選ぶ
 *   - onPick(path): 案内所では、結果の階と部屋を選ぶ。階のページでは、同じ階の結果だけを選ぶ
 *   - pathHref(path): 階のページで別の階の結果は、その階のページの URL（部屋は URL に持たせない）。それ以外はリンクにしない
 *
 * Reference: goal g052 AC-4・AC-5, docs/design-system.md「案内人の文面と探しもの」
 */

// ---- fixture ----

let serial = 0
const paper = (group: GroupSlug, room: string, title: string, level?: 1 | 2 | 3 | 4 | 5): Entry => {
    const g = findGroup(group)
    return {
        path: `${toVirtualPath(g.url)}/${room}/${serial++}.md`,
        floor: g.floor,
        group,
        room,
        title,
        excerpt: `${title} line`,
        href: g.url,
        tags: level === undefined ? [] : [room],
        ...(level === undefined ? {} : { level }),
    }
}

const ENTRIES: Entry[] = [
    paper("studies", "ai-llm", "LangChain", 2),
    paper("profile", "profile", "自己紹介"),
    paper("histories", "histories", "AI 開発"),
    paper("skills", "language", "TypeScript", 5),
    paper("skills", "ai-llm", "Claude Code", 4),
    paper("portfolios", "portfolios", "作品 1"),
]

const FLOOR: FloorId = "2f"
const onFloor = (id: FloorId) => ENTRIES.filter((entry) => entry.floor === id)
const LAYOUT = layoutFloor(findFloor(FLOOR), onFloor(FLOOR))
const DATA = buildGuideFloorData(LAYOUT, onFloor(FLOOR))
const SEARCHES = runSearches(ENTRIES)
const AI = SEARCHES.find((result) => result.command === "grep -rliE 'ai|llm|ml|mlops|openai' ~")!
const TREE = SEARCHES.find((result) => result.command === "tree -d -L 2 ~")!

const otherFloorHit = AI.hits.find((hit) => hit.floor !== FLOOR && hit.room !== null)!
const sameFloorHit = AI.hits.find((hit) => hit.floor === FLOOR && hit.room !== null)!
const sameFloorLine = TREE.hits.find((hit) => hit.floor === FLOOR)!
const otherFloorLine = TREE.hits.find((hit) => hit.floor === "3f")!

function build(place: GuidePlace, focus: GuideFocus, search: SearchResult | null = null) {
    const onSelect = vi.fn()
    const onSearch = vi.fn()
    const view = composeGuide({ place, data: DATA, focus, search })
    const props = guidePcProps({ place, floor: FLOOR, view, searches: SEARCHES, activeSearch: search, onSearch, onSelect })
    return { props, view, onSelect, onSearch }
}

const STAIRS: GuideFocus = { kind: "stairs" }
const FLOOR_FOCUS: GuideFocus = { kind: "floor" }
const neighbour = (offset: 1 | -1) => {
    const floors = ["b1", "1f", "2f", "3f", "rf"] as const
    return findFloor(floors[floors.indexOf(FLOOR) + offset])
}

describe("guidePcProps", () => {
    it("checks the fixture: hits on this floor and on other floors", () => {
        expect(otherFloorHit).toBeDefined()
        expect(sameFloorHit).toBeDefined()
        expect(sameFloorLine).toBeDefined()
        expect(otherFloorLine).toBeDefined()
    })

    it.each(["info", "floor"] as const)("passes the text, papers, destinations, scope and searches of the view (%s)", (place) => {
        const { props, view, onSearch } = build(place, { kind: "room", id: "histories" })
        expect(props.text).toBe(view.text)
        expect(props.papers).toEqual(view.papers)
        expect(props.destinations).toEqual(view.destinations)
        expect(props.rooms.scope).toBe(view.rooms.scope)
        expect(props.rooms.items.map(({ id, name }) => ({ id, name }))).toEqual(
            view.rooms.items.map(({ id, name }) => ({ id, name }))
        )
        expect(props.searches).toBe(SEARCHES)

        props.onSearch?.(AI.command)
        expect(onSearch).toHaveBeenCalledWith(AI.command)
    })

    it("passes the command of the active search, or null when there is none", () => {
        expect(build("floor", FLOOR_FOCUS, AI).props.activeSearch).toBe(AI.command)
        expect(build("floor", FLOOR_FOCUS).props.activeSearch).toBeNull()
    })

    describe("rooms", () => {
        it("links the items to other floors to those floor pages on a floor page", () => {
            const { props } = build("floor", STAIRS)
            const byId = new Map(props.rooms.items.map((item) => [item.id, item]))
            expect(byId.get(`floor:${neighbour(1).id}`)?.href).toBe(neighbour(1).url)
            expect(byId.get(`floor:${neighbour(-1).id}`)?.href).toBe(neighbour(-1).url)
            const corridor = props.rooms.items.find((item) => !item.id.startsWith("floor:"))!
            expect(corridor.href, "an item on this floor is a button").toBeUndefined()
        })

        it("keeps every item a button in the info center", () => {
            const { props } = build("info", STAIRS)
            expect(props.rooms.items.length).toBeGreaterThan(1)
            for (const item of props.rooms.items) expect(item.href, item.id).toBeUndefined()
        })
    })

    describe("onSelect", () => {
        it.each(["info", "floor"] as const)("selects the focus of an item on this floor (%s)", (place) => {
            const { props, view, onSelect } = build(place, FLOOR_FOCUS)
            const stairs = view.rooms.items.find((item) => item.target.kind === "focus" && item.target.focus.kind === "stairs")!
            props.onSelect?.(stairs.id)
            expect(onSelect).toHaveBeenCalledTimes(1)
            expect(onSelect).toHaveBeenCalledWith({ floor: FLOOR, focus: STAIRS })

            const room = view.rooms.items.find((item) => item.target.kind === "focus" && item.target.focus.kind === "room")!
            props.onSelect?.(room.id)
            expect(onSelect).toHaveBeenLastCalledWith({ floor: FLOOR, focus: (room.target as { focus: GuideFocus }).focus })
        })

        it("selects another floor from the stairs in the info center", () => {
            const { props, onSelect } = build("info", STAIRS)
            props.onSelect?.(`floor:${neighbour(1).id}`)
            expect(onSelect).toHaveBeenCalledWith({ floor: neighbour(1).id, focus: FLOOR_FOCUS })
        })

        it("does nothing for an unknown id", () => {
            const { props, onSelect } = build("info", STAIRS)
            props.onSelect?.("room:nowhere")
            expect(onSelect).not.toHaveBeenCalled()
        })
    })

    describe("result paths in the info center", () => {
        it("selects the floor and the room of a result on another floor", () => {
            const { props, onSelect } = build("info", FLOOR_FOCUS, AI)
            props.onPick?.(otherFloorHit.path)
            expect(onSelect).toHaveBeenCalledWith({ floor: otherFloorHit.floor, focus: { kind: "room", id: otherFloorHit.room } })
        })

        it("selects the floor of a tree line", () => {
            const { props, onSelect } = build("info", FLOOR_FOCUS, TREE)
            props.onPick?.(otherFloorLine.path)
            expect(onSelect).toHaveBeenCalledWith({ floor: "3f", focus: FLOOR_FOCUS })
        })

        it("makes no result a link", () => {
            for (const search of [AI, TREE]) {
                const { props } = build("info", FLOOR_FOCUS, search)
                for (const path of search.paths) expect(props.pathHref?.(path), path).toBeUndefined()
            }
        })

        it("ignores a path that is not in the active search", () => {
            const { props, onSelect } = build("info", FLOOR_FOCUS, AI)
            props.onPick?.("~/nowhere")
            expect(onSelect).not.toHaveBeenCalled()
        })
    })

    describe("result paths on a floor page", () => {
        it("links a result on another floor to that floor page, with no room in the URL", () => {
            const { props } = build("floor", FLOOR_FOCUS, AI)
            const href = props.pathHref?.(otherFloorHit.path)
            expect(href).toBe(findFloor(otherFloorHit.floor).url)
            expect(href, "no query or hash").not.toMatch(/[?#]/)
        })

        it("links a tree line of another floor to that floor page", () => {
            const { props } = build("floor", FLOOR_FOCUS, TREE)
            expect(props.pathHref?.(otherFloorLine.path)).toBe(findFloor("3f").url)
        })

        it("keeps a result on this floor a button that selects its room", () => {
            const { props, onSelect } = build("floor", FLOOR_FOCUS, AI)
            expect(props.pathHref?.(sameFloorHit.path)).toBeUndefined()
            props.onPick?.(sameFloorHit.path)
            expect(onSelect).toHaveBeenCalledWith({ floor: FLOOR, focus: { kind: "room", id: sameFloorHit.room } })
        })

        it("keeps the tree line of this floor a button that goes back to the floor", () => {
            const { props, onSelect } = build("floor", { kind: "room", id: "histories" }, TREE)
            expect(props.pathHref?.(sameFloorLine.path)).toBeUndefined()
            props.onPick?.(sameFloorLine.path)
            expect(onSelect).toHaveBeenCalledWith({ floor: FLOOR, focus: FLOOR_FOCUS })
        })

        it("does not select anything for a result on another floor", () => {
            const { props, onSelect } = build("floor", FLOOR_FOCUS, AI)
            props.onPick?.(otherFloorHit.path)
            expect(onSelect).not.toHaveBeenCalled()
        })
    })
})

describe("guidePcProps callers", () => {
    const source = (file: string) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf-8")

    it.each(["InfoCenter.tsx", "FloorView.tsx"])("%s builds the GuidePc props with guidePcProps", (file) => {
        const text = source(file)
        expect(text).toMatch(/import\s*\{[^}]*\bguidePcProps\b[^}]*\}\s*from\s*["']\.\/guide-pc-props["']/)
        expect(text, "calls guidePcProps").toMatch(/guidePcProps\(/)
        expect(text, "no own rooms mapping").not.toMatch(/rooms\.items\.map/)
        expect(text, "no own onPick").not.toMatch(/onPick\s*[=:]/)
        expect(text, "no own result lookup").not.toMatch(/hits\.find/)
    })

    it("lets FloorView go to another floor by a link, not by the router", () => {
        const text = source("FloorView.tsx")
        expect(text).not.toContain("next/navigation")
        expect(text).not.toMatch(/useRouter|router\.push/)
    })

    it("keeps guide-pc-props free of the modules that load markdown", () => {
        const specifiers = [...source("guide-pc-props.ts").matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1])
        for (const specifier of specifiers) {
            expect(specifier).not.toMatch(/(^|\/)(skills|profile|portfolio|entries)$|\.md$/)
        }
    })
})
