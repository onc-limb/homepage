import { FLOORS, findGroup, toVirtualPath, type FloorId, type GroupSlug } from "@/lib/building/floors"
import type { GuideEntry } from "@/lib/building/guide"
import { layoutFloor } from "@/lib/building/layout"
import { SOCIAL_LINKS } from "@/lib/constants"
import { categoryOrder } from "@/lib/skills-meta"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildProps } from "@/lib/walk/props"

import type { DesignSample } from "./types"
import { WalkSceneView } from "./walk-scene-view"

const CATEGORIES = categoryOrder.slice(0, 12)
const EXCERPT = "見本の紙です。"

const entriesOf = (slug: GroupSlug, rooms: readonly (string | null)[]): GuideEntry[] => {
    const { floor, url } = findGroup(slug)
    return rooms.map((room) => ({
        path: `${toVirtualPath(url)}/${room ?? slug}/sample.md`,
        floor,
        group: slug,
        room,
        title: room ?? slug,
        excerpt: EXCERPT,
        href: url,
    }))
}

// 机・本棚・額に置く仮の紙
const profilePapers = (): GuideEntry[] => {
    const { floor, url } = findGroup("profile")
    return [
        { file: "README.md", title: "自己紹介" },
        { file: "interests/sample.md", title: "関心" },
        { file: "certs/sample.md", title: "資格" },
    ].map(({ file, title }) => ({
        path: `${toVirtualPath(url)}/${file}`,
        floor,
        group: "profile",
        room: null,
        title,
        excerpt: EXCERPT,
        href: url,
    }))
}

// 1F と 3F の部屋は紙が無くてもできる
const ENTRIES: Partial<Record<FloorId, GuideEntry[]>> = {
    "1f": profilePapers(),
    b1: entriesOf("studies", CATEGORIES),
    "2f": [...entriesOf("histories", [null]), ...entriesOf("skills", CATEGORIES)],
    rf: SOCIAL_LINKS.map((link, index) => ({
        path: `${toVirtualPath("/rf")}/${index + 1}.url`,
        floor: "rf",
        group: null,
        room: null,
        title: link.name,
        excerpt: link.note,
        href: link.url,
    })),
}

// md を読むモジュールをブラウザーへ渡さないように、物と家具はここで決めて props で渡す
const SCENE_FLOORS = FLOORS.map((floor) => {
    const entries = ENTRIES[floor.id] ?? []
    const layout = layoutFloor(floor, entries)
    const props = buildProps(layout, entries)
    return { layout, props, furniture: buildFurniture(layout, props) }
})

export const walkSceneSample: DesignSample = {
    id: "walk-scene",
    title: "WalkScene",
    Sample: () => <WalkSceneView floors={SCENE_FLOORS} />,
}
