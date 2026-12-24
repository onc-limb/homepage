import { FLOORS, findFloor, findGroup, floorTitle, visibleGroups, type FloorId, type GroupSlug } from "@/lib/building/floors"
import type { FloorLayout } from "@/lib/building/layout"
import { categoryLabels, type SkillCategory } from "@/lib/skills-meta"

import { DoorButton } from "./DoorButton"
import { FloorMap } from "./FloorMap"
import { ROOF_FILL, UNPRESSED_FILLS } from "./floor-guide-styles"
import { TRIANGLE_CLIP } from "./surface-styles"

type PeekBandBaseProps = {
    floor: FloorId
    group: GroupSlug
    /** The layout of `floor`, built on the server side (lib/building/layout.ts). */
    layout: FloorLayout
}

type PeekBandProps = PeekBandBaseProps &
    (
        | { room?: undefined; title?: undefined }
        // A detail page: the room of the paper and the paper's title.
        | { room: string; title: string }
    )

export class PeekBandInputError extends Error {
    constructor(message: string) {
        super(message)
        this.name = "PeekBandInputError"
    }
}

const PLACE_SEPARATOR = " › "

/** The accessible name of the band: it is a navigation landmark (the doors) before the h1. */
export const PEEK_BAND_LABEL = "いまいる場所"

const CURRENT_FLOOR_FRAME = "border-2 border-ds-prompt bg-ds-surface font-bold"
const OTHER_FLOOR_FRAME = "border border-ds-border-strong"

type Door = { label: string; href: string }

/**
 * The strip above a group or detail page: the floor map with the current room(s) selected,
 * the place as one line of text and the doors to move on. The guide on the left is wide screens only.
 * The map is a picture (not interactive); moving is done by the doors.
 */
export function PeekBand({ floor: floorId, group: slug, layout, room, title }: PeekBandProps) {
    const floor = findFloor(floorId)
    const group = findGroup(slug)
    if (!floor.groups.some((g) => g.slug === slug)) {
        throw new PeekBandInputError(`Group ${slug} is not on floor ${floorId}`)
    }
    if (layout.floor !== floorId) {
        throw new PeekBandInputError(`Layout is of floor ${layout.floor}, not ${floorId}`)
    }

    const back: Door = { label: `${floor.label} へ戻る`, href: floor.url }
    let selected: string[]
    let place: string[]
    let doors: Door[]
    if (room === undefined) {
        selected = layout.rooms.filter((r) => r.group === slug).map((r) => r.id)
        place = [floorTitle(floor), group.name]
        const others = visibleGroups(floor, layout.rooms).filter((g) => g.slug !== slug)
        doors = [back, ...others.map((g) => ({ label: g.name, href: g.url }))]
    } else {
        const found = layout.rooms.find((r) => r.id === room)
        if (!found) throw new PeekBandInputError(`Room is not on floor ${floorId}: ${room}`)
        if (found.group !== slug) throw new PeekBandInputError(`Room ${room} does not belong to group ${slug}`)
        // Groups that split into one room per category put the category between the group and the title.
        const category = group.roomName === null ? categoryLabels[room as SkillCategory] : undefined
        if (group.roomName === null && category === undefined) {
            throw new PeekBandInputError(`Room ${room} is not a category of group ${slug}`)
        }
        selected = [room]
        place = [floor.label, group.name, ...(category === undefined ? [] : [category]), title]
        doors = [{ label: `${group.name}の一覧へ`, href: group.url }, back]
    }

    return (
        <nav
            aria-label={PEEK_BAND_LABEL}
            data-part="peek-band"
            className="flex flex-col gap-ds-3 border-y border-ds-border py-ds-3 md:flex-row md:items-center md:gap-ds-4"
        >
            <div data-part="peek-guide" aria-hidden="true" className="hidden shrink-0 flex-col gap-ds-1 md:flex">
                <span data-part="roof" className={`${ROOF_FILL} ${TRIANGLE_CLIP}`} />
                {[...FLOORS].reverse().map((f) => {
                    const frame =
                        f.id === floorId ? CURRENT_FLOOR_FRAME : `${OTHER_FLOOR_FRAME} ${UNPRESSED_FILLS[f.material]}`
                    return (
                        <div
                            key={f.id}
                            data-floor={f.id}
                            className={`flex items-center gap-ds-2 px-ds-2 py-ds-1 font-ds text-ds-sm text-ds-fg ${frame}`}
                        >
                            <span>{f.label}</span>
                            <span className="font-ds-prose">{f.navName}</span>
                        </div>
                    )
                })}
            </div>
            <div className="w-full max-w-ds-map-small shrink-0">
                <FloorMap
                    layout={layout}
                    size="small"
                    selected={selected}
                    labels={room !== undefined}
                    interactive={false}
                />
            </div>
            <div className="flex min-w-0 flex-col gap-ds-2">
                <p className="font-ds-prose font-bold text-ds-fg">{place.join(PLACE_SEPARATOR)}</p>
                <div className="flex flex-wrap gap-ds-2">
                    {doors.map((door) => (
                        <DoorButton key={door.href} size="small" href={door.href}>
                            {door.label}
                        </DoorButton>
                    ))}
                </div>
            </div>
        </nav>
    )
}
