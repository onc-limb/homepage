"use client"

import { useSyncExternalStore } from "react"

import { DoorButton } from "@/components/ds/DoorButton"

import { showWalk } from "./lodge-view"

const subscribeNothing = () => () => {}

/** 「山荘を歩く」. It keeps its place in the HTML, but shows only once it can open. */
export function WalkDoor() {
    const ready = useSyncExternalStore(subscribeNothing, () => true, () => false)

    return (
        <span className={ready ? "flex" : "invisible flex"}>
            <DoorButton onClick={showWalk}>山荘を歩く</DoorButton>
        </span>
    )
}
