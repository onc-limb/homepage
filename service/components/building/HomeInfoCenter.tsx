"use client"

import { useEffect, useState, type ComponentProps } from "react"

import type { GuideSelection } from "@/lib/building/guide"

import { INITIAL_SELECTION, InfoCenter } from "./InfoCenter"
import { leaveLodge, subscribeWalkFloor } from "./lodge-view"

type HomeInfoCenterProps = Pick<ComponentProps<typeof InfoCenter>, "layouts" | "guides" | "searches">

/**
 * The info center of Home. It holds the selection and the search itself, so that 「外から見る」 can put both back
 * (1F, no search) while it takes the visitor back to the first screen, and follow the floor of the walk.
 */
export function HomeInfoCenter({ layouts, guides, searches }: HomeInfoCenterProps) {
    const [selection, setSelection] = useState<GuideSelection>(INITIAL_SELECTION)
    const [activeCommand, setActiveCommand] = useState<string | null>(null)

    useEffect(
        () =>
            subscribeWalkFloor((floor) => {
                setSelection((current) => ({ ...INITIAL_SELECTION, floor: floor ?? current.floor }))
                setActiveCommand(null)
            }),
        []
    )

    const leave = () => {
        setSelection(INITIAL_SELECTION)
        setActiveCommand(null)
        leaveLodge()
    }

    return (
        <InfoCenter
            layouts={layouts}
            guides={guides}
            searches={searches}
            selection={selection}
            onSelectionChange={setSelection}
            activeCommand={activeCommand}
            onActiveCommandChange={setActiveCommand}
            onLeave={leave}
        />
    )
}
