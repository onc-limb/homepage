import { PeekBand } from "@/components/ds/PeekBand"
import { findFloor, findGroup, toVirtualPath } from "@/lib/building/floors"
import { layoutFloor } from "@/lib/building/layout"
import { categoryOrder } from "@/lib/skills-meta"

import type { DesignSample } from "./types"

const skills = findGroup("skills")
const histories = findGroup("histories")
const floor = findFloor(skills.floor)
const SAMPLE_TITLE = "TypeScript"
const [detailRoom, otherRoom] = categoryOrder

const paper = (group: typeof skills, room: string | null, name: string) => ({
    path: `${toVirtualPath(group.url)}/${name}.md`,
    floor: group.floor,
    group: group.slug,
    room,
    title: name,
})

const layout = layoutFloor(floor, [
    paper(histories, histories.slug, "history"),
    paper(skills, detailRoom, SAMPLE_TITLE),
    paper(skills, otherRoom, "Sample"),
])

export const peekBandSample: DesignSample = {
    id: "peek-band",
    title: "PeekBand",
    Sample: () => (
        <div className="flex flex-col gap-ds-4">
            <PeekBand floor={floor.id} group={skills.slug} layout={layout} />
            <PeekBand floor={floor.id} group={skills.slug} layout={layout} room={detailRoom} title={SAMPLE_TITLE} />
        </div>
    ),
}
