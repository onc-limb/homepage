import { PeekBand } from "@/components/ds/PeekBand"
import { getEntries } from "@/lib/building/entries"
import { findFloor, findGroup, type GroupSlug } from "@/lib/building/floors"
import { layoutFloor, roomIdOf } from "@/lib/building/layout"

export class FloorPeekError extends Error {
    constructor(message: string) {
        super(message)
        this.name = "FloorPeekError"
    }
}

/**
 * Server side of the peek band: the layout of the group's floor comes from the papers.
 * Without `paperPath` the band is for the group page; with the virtual path of a paper it is for that paper's detail page.
 */
export async function floorPeek(slug: GroupSlug, paperPath?: string) {
    const group = findGroup(slug)
    const floorId = group.floor
    const onFloor = (await getEntries()).filter((entry) => entry.floor === floorId)
    const layout = layoutFloor(findFloor(floorId), onFloor)
    if (paperPath === undefined) return <PeekBand floor={floorId} group={slug} layout={layout} />

    const paper = onFloor.find((entry) => entry.path === paperPath)
    if (!paper) throw new FloorPeekError(`No paper at ${paperPath} on floor ${floorId}`)
    return <PeekBand floor={floorId} group={slug} layout={layout} room={roomIdOf(paper)} title={paper.title} />
}
