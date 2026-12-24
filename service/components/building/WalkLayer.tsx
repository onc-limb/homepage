"use client"

import { useRef, useSyncExternalStore } from "react"

import { DoorButton } from "@/components/ds/DoorButton"
import { MUTED_PROSE } from "@/components/ds/text-styles"
import { WALK_LOADING_LINE, WalkScreen, type WalkFloor } from "@/components/walk/WalkScreen"

import {
    fallBackToGuide,
    isLodgeEntering,
    isLodgeOutside,
    isWalkOn,
    leaveLodge,
    showGuide,
    subscribeLodgeView,
    tellWalkFloor,
} from "./lodge-view"

// Hidden by CSS and shown by the walk-on variant, under the first screen and over the sticky header.
const LAYER =
    "hidden walk-on:block fixed inset-x-0 top-0 h-dvh z-ds-walk bg-ds-bg font-ds text-ds-base text-ds-fg " +
    "pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] " +
    "pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"

/** The walk of Home. three is read only once the walk is on and the visitor is entering or inside. */
export function WalkLayer({ floors }: { floors: readonly WalkFloor[] }) {
    const outside = useSyncExternalStore(subscribeLodgeView, isLodgeOutside, () => false)
    const entering = useSyncExternalStore(subscribeLodgeView, isLodgeEntering, () => false)
    const walk = useSyncExternalStore(subscribeLodgeView, isWalkOn, () => false)
    const layer = useRef<HTMLDivElement>(null)

    return (
        <div ref={layer} data-part="walk-layer" className={LAYER}>
            {walk && (!outside || entering) ? (
                <WalkScreen
                    floors={floors}
                    onGuide={showGuide}
                    onFail={() => fallBackToGuide(Boolean(layer.current?.contains(document.activeElement)))}
                    onFloor={tellWalkFloor}
                    onLeave={leaveLodge}
                />
            ) : (
                // Until React runs the walk, the door to the guidebook still works (lodgeBootScript).
                <div className="flex h-full flex-col items-center justify-center gap-ds-2">
                    <p className={MUTED_PROSE}>{WALK_LOADING_LINE}</p>
                    <DoorButton onClick={showGuide}>攻略本</DoorButton>
                </div>
            )}
        </div>
    )
}
