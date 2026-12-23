// The durations, delays and easings of the transitions, by name. Components write no times or
// easings of their own: they use the transitions below (and the *_MS values for timers).
const MOTION = {
    room: { durationMs: 300 },
    floor: { durationMs: 600, easing: "cubic-bezier(.2,.7,.2,1)" },
    // Entering the lodge (Maze.dc.html 637-640): zoom to the door, the door opens during the zoom, the first screen fades.
    lodgeZoom: { durationMs: 1100, easing: "cubic-bezier(.5,0,.3,1)" },
    doorOpen: { durationMs: 350, delayMs: 350 },
    entranceFade: { durationMs: 400, delayMs: 850 },
    // Both covering the walk and uncovering it, while the floor changes on the stairs.
    stairsCover: { durationMs: 250 },
} as const

type Motion = { durationMs: number; delayMs?: number; easing?: string }

const transitionOf = (property: string, { durationMs, delayMs, easing }: Motion): string =>
    [property, `${durationMs}ms`, easing, delayMs === undefined ? undefined : `${delayMs}ms`]
        .filter((part) => part !== undefined)
        .join(" ")

export const ROOM_TRANSITION = ["background-color", "border-color"]
    .map((property) => transitionOf(property, MOTION.room))
    .join(", ")
export const FLOOR_MOVE_TRANSITION = transitionOf("transform", MOTION.floor)
export const LODGE_ZOOM_TRANSITION = transitionOf("transform", MOTION.lodgeZoom)
export const DOOR_OPEN_TRANSITION = transitionOf("transform", MOTION.doorOpen)
export const ENTRANCE_FADE_TRANSITION = transitionOf("opacity", MOTION.entranceFade)
export const STAIRS_COVER_TRANSITION = transitionOf("opacity", MOTION.stairsCover)

const endOf = ({ durationMs, delayMs = 0 }: Motion): number => delayMs + durationMs

/** When the first screen starts to fade: it is still opaque, so the page under it may change size here. */
export const LODGE_FADE_START_MS = MOTION.entranceFade.delayMs

/** When the last of the entering motions ends: the first screen is over from here. */
export const LODGE_ENTER_MS = Math.max(endOf(MOTION.lodgeZoom), endOf(MOTION.doorOpen), endOf(MOTION.entranceFade))

export const STAIRS_COVER_MS = endOf(MOTION.stairsCover)

/** Reduced motion is read from the OS setting (not from the width, so ADR-0001 is not touched). */
export const PREFERS_REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"
