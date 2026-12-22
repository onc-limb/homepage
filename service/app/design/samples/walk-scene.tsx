import { FLOORS, findGroup, toVirtualPath, type FloorId, type GroupSlug } from "@/lib/building/floors"
import { layoutFloor, type LayoutEntry } from "@/lib/building/layout"
import { SOCIAL_LINKS } from "@/lib/constants"
import { categoryOrder } from "@/lib/skills-meta"

import type { DesignSample } from "./types"
import { WalkSceneView } from "./walk-scene-view"

const CATEGORIES = categoryOrder.slice(0, 12)

const entriesOf = (slug: GroupSlug, rooms: readonly (string | null)[]): LayoutEntry[] => {
    const { floor, url } = findGroup(slug)
    return rooms.map((room) => ({
        path: `${toVirtualPath(url)}/${room ?? slug}/sample.md`,
        floor,
        group: slug,
        room,
        title: room ?? slug,
    }))
}

// 1F と 3F の部屋は紙が無くてもできる
const ENTRIES: Partial<Record<FloorId, LayoutEntry[]>> = {
    b1: entriesOf("studies", CATEGORIES),
    "2f": [...entriesOf("histories", [null]), ...entriesOf("skills", CATEGORIES)],
    rf: SOCIAL_LINKS.map((link, index) => ({
        path: `${toVirtualPath("/rf")}/${index + 1}.url`,
        floor: "rf",
        group: null,
        room: null,
        title: link.name,
    })),
}

const LAYOUTS = FLOORS.map((floor) => layoutFloor(floor, ENTRIES[floor.id] ?? []))

export const walkSceneSample: DesignSample = {
    id: "walk-scene",
    title: "WalkScene",
    Sample: () => <WalkSceneView layouts={LAYOUTS} />,
}
