import type { GuidePcProps } from "@/components/ds/GuidePc"
import { findFloor, type FloorId } from "@/lib/building/floors"
import type { GuideFocus, GuidePlace, GuideSelection, GuideView } from "@/lib/building/guide"
import type { SearchResult } from "@/lib/building/searches"

const FLOOR_FOCUS: GuideFocus = { kind: "floor" }

type GuidePcPropsInput = {
    place: GuidePlace
    /** The floor the guide is on. */
    floor: FloorId
    view: GuideView
    searches: readonly SearchResult[]
    activeSearch: SearchResult | null
    onSearch: (command: string) => void
    onSelect: (selection: GuideSelection) => void
}

/**
 * The props of the guide PC, shared by the info center and the floor pages. They differ only by `place`:
 * in the info center everything is chosen on the page; on a floor page the way to another floor,
 * and a result on another floor, is a link to that floor page (no room in the URL).
 */
export function guidePcProps({
    place,
    floor,
    view,
    searches,
    activeSearch,
    onSearch,
    onSelect,
}: GuidePcPropsInput): GuidePcProps {
    const onFloorPage = place === "floor"
    return {
        text: view.text,
        papers: view.papers,
        destinations: view.destinations,
        rooms: {
            scope: view.rooms.scope,
            items: view.rooms.items.map(({ id, name, target }) =>
                onFloorPage && target.kind === "floor"
                    ? { id, name, href: findFloor(target.floor).url }
                    : { id, name }
            ),
        },
        searches,
        activeSearch: activeSearch?.command ?? null,
        onSearch,
        onSelect: (id) => {
            const item = view.rooms.items.find((candidate) => candidate.id === id)
            if (item?.target.kind === "focus") onSelect({ floor, focus: item.target.focus })
            if (item?.target.kind === "floor") onSelect({ floor: item.target.floor, focus: FLOOR_FOCUS })
        },
        onPick: (path) => {
            const hit = activeSearch?.hits.find((candidate) => candidate.path === path)
            if (!hit || (onFloorPage && hit.floor !== floor)) return
            onSelect({ floor: hit.floor, focus: hit.room === null ? FLOOR_FOCUS : { kind: "room", id: hit.room } })
        },
        pathHref: (path) => {
            if (!onFloorPage) return undefined
            const hit = activeSearch?.hits.find((candidate) => candidate.path === path)
            return hit && hit.floor !== floor ? findFloor(hit.floor).url : undefined
        },
    }
}
