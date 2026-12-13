"use client"

import { useState } from "react"

import { FloorMap } from "@/components/ds/FloorMap"
import { GuidePc } from "@/components/ds/GuidePc"
import { MAP_AND_GUIDE_COLUMNS } from "@/components/ds/screen-styles"
import { composeGuide, toggleSearch, type GuideFloorData, type GuideFocus } from "@/lib/building/guide"
import type { FloorLayout } from "@/lib/building/layout"
import { litRoomsOn, type SearchResult } from "@/lib/building/searches"

import { guidePcProps } from "./guide-pc-props"

type FloorViewProps = {
    layout: FloorLayout
    guide: GuideFloorData
    searches: readonly SearchResult[]
}

const FLOOR_FOCUS: GuideFocus = { kind: "floor" }

/**
 * The map of one floor and the guide PC, under the doors of a floor page. It composes the guide as the info
 * center does, except that the floor page has no link to itself, 上の階・下の階 are links to the floor pages,
 * and a result on another floor is a link to that floor page.
 */
export function FloorView({ layout, guide, searches }: FloorViewProps) {
    const [focus, setFocus] = useState<GuideFocus>(FLOOR_FOCUS)
    const [activeCommand, setActiveCommand] = useState<string | null>(null)
    const activeSearch = searches.find((search) => search.command === activeCommand) ?? null

    const view = composeGuide({ place: "floor", data: guide, focus, search: activeSearch })

    return (
        <div className={MAP_AND_GUIDE_COLUMNS}>
            <FloorMap
                layout={layout}
                selected={focus.kind === "room" ? focus.id : null}
                stairsSelected={focus.kind === "stairs"}
                lit={activeSearch ? litRoomsOn(activeSearch, layout.floor) : []}
                onSelect={(id) => setFocus({ kind: "room", id })}
            />
            <GuidePc
                {...guidePcProps({
                    place: "floor",
                    floor: layout.floor,
                    view,
                    searches,
                    activeSearch,
                    onSearch: (command) => setActiveCommand((active) => toggleSearch(active, command)),
                    onSelect: (selection) => setFocus(selection.focus),
                })}
            />
        </div>
    )
}
