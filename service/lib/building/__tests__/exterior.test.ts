import { describe, expect, it } from "vitest"

import { lodgeEntrance, lodgeExteriorGeometry, WINDOW_COUNTS } from "@/lib/building/exterior"
import { FLOORS, findFloor } from "@/lib/building/floors"
import { layoutFloor, projectTopDown, type Point } from "@/lib/building/layout"

/**
 * Contract tests for the geometry of the lodge seen from outside (lib/building/exterior.ts).
 *
 *   lodgeExteriorGeometry(size).aspectRatio   width / height of the drawing (Maze.dc.html SW / SG)
 *   lodgeEntrance(size) = { origin: { x, y }, scale }
 *     origin: the centre of the entrance door as fractions (0..1) of the drawing's width and height
 *             (Maze.dc.html 638: X.org = cB.x + ddx + dw / 2, dty + dh / 2 - dw * 0.25)
 *     scale:  how far entering zooms in (Maze.dc.html 641: scale(5))
 *
 * Reference: order.md 制約（入る動き: 外観の幾何（扉の中心・寄る先）は純関数に置き、寄る動きはそこから読む）, AC-6
 */

// ---- モック（docs/design-system/mock/Maze.dc.html 612-641）から写した値 ----
const SIZES = {
    wide: { width: 1000, height: 780, scale: 0.8, floorHeight: 96 },
    narrow: { width: 358, height: 400, scale: 0.36, floorHeight: 46 },
} as const
type Size = keyof typeof SIZES
const SIZE_NAMES = Object.keys(SIZES) as Size[]
const ENTER_SCALE = 5

const WALLED = [...FLOORS].reverse().filter((f) => f.material !== "deck")
const DOOR_ROW = WALLED.findIndex((f) => f.id === findFloor("1f").id)
const { building } = layoutFloor(findFloor("1f"), [])

function place(size: Size, point: Point): Point {
    const s = SIZES[size]
    const top = (s.height - WALLED.length * s.floorHeight) / 2
    const p = projectTopDown(point)
    return { x: s.width / 2 + p.x * s.scale, y: top + p.y * s.scale }
}

/** The door centre in px of the mock drawing (without the mock's rounding). */
function doorCentre(size: Size): Point {
    const s = SIZES[size]
    const corner = place(size, { x: building.x + building.w, y: building.y + building.h })
    const right = place(size, { x: building.x + building.w, y: building.y })
    const shadeWidth = right.x - corner.x
    const inset = shadeWidth * 0.44
    const doorWidth = shadeWidth * 0.12
    const doorHeight = s.floorHeight * 0.7 - 2
    const doorTop = corner.y + DOOR_ROW * s.floorHeight + s.floorHeight * 0.3 - inset * 0.5
    return { x: corner.x + inset + doorWidth / 2, y: doorTop + doorHeight / 2 - doorWidth * 0.25 }
}

describe("lodgeExteriorGeometry()", () => {
    it.each(SIZE_NAMES)("gives the %s drawing the mock's width over height", (size) => {
        expect(lodgeExteriorGeometry(size).aspectRatio).toBeCloseTo(SIZES[size].width / SIZES[size].height, 6)
    })

    it("keeps the two sizes apart: they are not the same shape", () => {
        expect(lodgeExteriorGeometry("narrow").aspectRatio).not.toBeCloseTo(lodgeExteriorGeometry("wide").aspectRatio, 2)
    })
})

// The faces are box-border with a 2px edge; absolute children are placed inside it (the padding box).
const FACE_EDGE_PX = 2

describe("lodgeExteriorGeometry() windows", () => {
    it.each(SIZE_NAMES)("places the %s windows where the mock does, inside the 2px edge of each face", (size) => {
        const s = SIZES[size]
        const g = lodgeExteriorGeometry(size)
        for (const face of ["light", "shade"] as const) {
            const faceWidth = g.walls[face][0].width * s.width
            const innerWidth = faceWidth - 2 * FACE_EDGE_PX
            const innerHeight = s.floorHeight - 2 * FACE_EDGE_PX
            const count = WINDOW_COUNTS[face]
            expect(g.windows[face]).toHaveLength(count)
            g.windows[face].forEach((box, k) => {
                // Maze.dc.html wins(fw, n): x = fw * (k + 0.5) / n - fw * 0.05, y = SH * 0.26, w = fw * 0.1, h = SH * 0.42
                const mock = {
                    left: (faceWidth * (k + 0.5)) / count - faceWidth * 0.05,
                    top: s.floorHeight * 0.26,
                    width: faceWidth * 0.1,
                    height: s.floorHeight * 0.42,
                }
                const px = {
                    left: box.left * innerWidth,
                    top: box.top * innerHeight,
                    width: box.width * innerWidth,
                    height: box.height * innerHeight,
                }
                for (const key of ["left", "top", "width", "height"] as const) {
                    expect(Math.abs(px[key] - mock[key]), `${face} ${k} ${key}: ${px[key]} vs ${mock[key]}`).toBeLessThanOrEqual(0.01)
                }
            })
        }
    })
})

describe("lodgeEntrance()", () => {
    it.each(SIZE_NAMES)("zooms the %s drawing toward the centre of the entrance door", (size) => {
        const s = SIZES[size]
        const centre = doorCentre(size)
        const { origin } = lodgeEntrance(size)
        // Within half a mock pixel.
        expect(Math.abs(origin.x * s.width - centre.x), `x: ${origin.x * s.width} vs ${centre.x}`).toBeLessThanOrEqual(0.5)
        expect(Math.abs(origin.y * s.height - centre.y), `y: ${origin.y * s.height} vs ${centre.y}`).toBeLessThanOrEqual(0.5)
    })

    it.each(SIZE_NAMES)("zooms the %s drawing five times, as the mock does", (size) => {
        expect(lodgeEntrance(size).scale).toBe(ENTER_SCALE)
    })
})
