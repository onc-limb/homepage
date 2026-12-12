import type { CSSProperties, ReactElement } from "react"

import { lodgeEntrance, lodgeExteriorGeometry, WALLED_FLOORS, type FractionBox, type LodgeSize } from "@/lib/building/exterior"
import type { FloorMaterial } from "@/lib/building/floors"
import { TOP_DOWN_TRANSFORM } from "@/lib/building/layout"

import { DOOR_OPEN_TRANSITION, LODGE_ZOOM_TRANSITION } from "./motion-styles"
import { Planks } from "./Planks"
import { BELOW_MD_ONLY, FROM_MD_ONLY } from "./screen-styles"
import { MAP_EDGE, TRIANGLE_CLIP } from "./surface-styles"

type LodgeExteriorProps = {
    door?: "closed" | "open"
    /** Draws one size only. Without it both are drawn and switched at md (ADR-0001). */
    size?: LodgeSize
    /** Zooms toward the entrance door and opens it (the motion of entering the lodge). */
    entering?: boolean
}

// atan(0.5): the lean that makes the two faces read as one box seen from above.
const WALL_SKEW_DEG = 26.565
// Wooden faces carry lit windows: four on the light face, three on the shade face.
const WINDOW_COUNTS = { light: 4, shade: 3 } as const
const WINDOW = { inset: 0.05, top: 0.26, width: 0.1, height: 0.42 } as const
// 32 joints at ds-space-4 (24px) cover the terrace even at the wide size.
const TERRACE_PLANK_COUNT = 32

// The frame is as wide as the viewport up to its named max width; the inside follows it in percentages.
const MAX_WIDTH: Record<LodgeSize, string> = { wide: "max-w-ds-lodge", narrow: "max-w-ds-lodge-narrow" }
const SIZE_VISIBILITY: Record<LodgeSize, string> = { narrow: BELOW_MD_ONLY, wide: FROM_MD_ONLY }

// Face fills by floor material; only the wooden floors carry windows.
const FACE_FILL: Record<
    Exclude<FloorMaterial, "deck">,
    { light: string; shade: string; windows: boolean }
> = {
    wood: { light: "bg-ds-map-wood-wall", shade: "bg-ds-map-wood-shade", windows: true },
    stone: { light: "bg-ds-map-stone-wall", shade: "bg-ds-map-stone-shade", windows: false },
}
const WALLS = WALLED_FLOORS.map((floor) => ({ ...floor, fill: FACE_FILL[floor.material as keyof typeof FACE_FILL] }))

const percent = (fraction: number) => `${fraction * 100}%`
const boxStyle = (box: FractionBox): CSSProperties => ({
    left: percent(box.left),
    top: percent(box.top),
    width: percent(box.width),
    height: percent(box.height),
})
const skew = (face: "light" | "shade") => `skewY(${face === "light" ? WALL_SKEW_DEG : -WALL_SKEW_DEG}deg)`

function windowsOf(count: number): ReactElement[] {
    return Array.from({ length: count }, (_, i) => (
        <span
            key={i}
            data-part="window"
            className={`absolute box-border bg-ds-map-lit ${MAP_EDGE}`}
            style={{
                left: percent((i + 0.5) / count - WINDOW.inset),
                top: percent(WINDOW.top),
                width: percent(WINDOW.width),
                height: percent(WINDOW.height),
            }}
        />
    ))
}

function Drawing({
    size,
    door,
    entering,
    visibility,
}: {
    size: LodgeSize
    door: "closed" | "open"
    entering: boolean
    visibility?: string
}) {
    const g = lodgeExteriorGeometry(size)
    const entrance = lodgeEntrance(size)
    const frameMotion: CSSProperties = entering
        ? {
              transform: `scale(${entrance.scale})`,
              transformOrigin: `${percent(entrance.origin.x)} ${percent(entrance.origin.y)}`,
              transition: LODGE_ZOOM_TRANSITION,
          }
        : {}

    // A conifer: a trunk under two triangular tiers, with the two tree colours swapped by index.
    const treeAt = (index: number): ReactElement => {
        const lower = index % 2 ? "bg-ds-map-tree-1" : "bg-ds-map-tree-2"
        const upper = index % 2 ? "bg-ds-map-tree-2" : "bg-ds-map-tree-1"
        return (
            <span
                key={index}
                data-part="tree"
                data-row={g.trees[index].front ? "front" : "back"}
                className="absolute"
                style={boxStyle(g.trees[index].box)}
            >
                <span
                    className="absolute bg-ds-map-trunk"
                    style={{ left: "43%", bottom: 0, width: "14%", height: "22%" }}
                />
                <span
                    className={`absolute ${lower} ${TRIANGLE_CLIP}`}
                    style={{ left: 0, top: "30%", width: "100%", height: "54%" }}
                />
                <span
                    className={`absolute ${upper} ${TRIANGLE_CLIP}`}
                    style={{ left: "12%", top: 0, width: "76%", height: "50%" }}
                />
            </span>
        )
    }

    return (
        <div
            aria-hidden="true"
            data-part="lodge-exterior"
            data-size={size}
            data-door={door}
            className={`relative w-full ${MAX_WIDTH[size]}${visibility ? ` ${visibility}` : ""}`}
            style={{ aspectRatio: g.aspectRatio, ...frameMotion }}
        >
            {g.hills.map((hill, i) => (
                <span
                    key={i}
                    data-part="hill"
                    className={`absolute bg-ds-map-hill ${TRIANGLE_CLIP}`}
                    style={boxStyle(hill)}
                />
            ))}
            {g.trees.map((tree, index) => (tree.front ? null : treeAt(index)))}
            <span
                data-part="terrace"
                className={`absolute box-border bg-ds-map-deck ${MAP_EDGE}`}
                style={{ ...boxStyle(g.terrace), transform: TOP_DOWN_TRANSFORM }}
            >
                <Planks material="deck" count={TERRACE_PLANK_COUNT} />
            </span>
            {WALLS.map((floor, row) =>
                (["light", "shade"] as const).map((face) => (
                    <span
                        key={`${floor.id}-${face}`}
                        data-part="wall"
                        data-floor={floor.id}
                        data-face={face}
                        className={`absolute box-border ${MAP_EDGE} ${floor.fill[face]}`}
                        style={{ ...boxStyle(g.walls[face][row]), transform: skew(face), transformOrigin: "0 0" }}
                    >
                        {floor.fill.windows ? windowsOf(WINDOW_COUNTS[face]) : null}
                    </span>
                ))
            )}
            {(["light", "shade"] as const).map((face) => (
                <span
                    key={face}
                    data-part="tower-wall"
                    data-face={face}
                    className={`absolute box-border ${MAP_EDGE} ${FACE_FILL.wood[face]}`}
                    style={{ ...boxStyle(g.towerWalls[face]), transform: skew(face), transformOrigin: "0 0" }}
                />
            ))}
            <span
                data-part="door"
                className={`absolute box-border bg-ds-surface ${MAP_EDGE}`}
                style={{ ...boxStyle(g.door), transform: skew("shade"), transformOrigin: "0 0" }}
            >
                <span
                    data-part="door-leaf"
                    className="absolute bg-ds-accent"
                    style={{
                        left: 0,
                        top: 0,
                        width: "100%",
                        height: "100%",
                        transformOrigin: "0 50%",
                        transform: door === "open" || entering ? "scaleX(0.1)" : "none",
                        ...(entering ? { transition: DOOR_OPEN_TRANSITION } : {}),
                    }}
                />
            </span>
            <span
                data-part="tower-top"
                className={`absolute box-border bg-ds-map-wood-wall ${MAP_EDGE}`}
                style={{ ...boxStyle(g.towerTop), transform: TOP_DOWN_TRANSFORM }}
            />
            {g.trees.map((tree, index) => (tree.front ? treeAt(index) : null))}
        </div>
    )
}

export function LodgeExterior({ door = "closed", size, entering = false }: LodgeExteriorProps) {
    if (size) return <Drawing size={size} door={door} entering={entering} />
    return (
        <>
            {(["narrow", "wide"] as const).map((each) => (
                <Drawing key={each} size={each} door={door} entering={entering} visibility={SIZE_VISIBILITY[each]} />
            ))}
        </>
    )
}
