import { useId } from "react"

import type { FloorMaterial } from "@/lib/building/floors"

// SVG attributes cannot take var(), so the board width is the value of --ds-space-4 (24px) written once here;
// a test keeps it equal to the spec. The joint is the right edge of each board, 2px wide like the old border-r-2.
const PLANK_PITCH = 24
const JOINT_WIDTH = 2
const JOINT_COLOR: Record<FloorMaterial, string> = {
    wood: "fill-ds-map-wood-joint",
    stone: "fill-ds-map-stone-joint",
    deck: "fill-ds-map-deck-joint",
}

/** The joints of the boards of a surface, drawn by one repeating pattern whatever the surface's width. */
export function Planks({ material = "wood" }: { material?: FloorMaterial }) {
    const patternId = useId()
    return (
        <svg aria-hidden="true" data-part="planks" className="absolute h-full w-full">
            <defs>
                <pattern id={patternId} patternUnits="userSpaceOnUse" width={PLANK_PITCH} height={PLANK_PITCH}>
                    <rect
                        x={PLANK_PITCH - JOINT_WIDTH}
                        y={0}
                        width={JOINT_WIDTH}
                        height={PLANK_PITCH}
                        className={JOINT_COLOR[material]}
                    />
                </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${patternId})`} />
        </svg>
    )
}
