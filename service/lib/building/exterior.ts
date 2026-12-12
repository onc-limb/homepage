import { FLOORS, findFloor } from "./floors"
import { layoutFloor, projectTopDown, type Point } from "./layout"

/**
 * The geometry of the lodge seen from outside (components/ds/LodgeExterior.tsx draws it).
 *
 * The expressions are those of the first-screen exterior in Maze.dc.html (SW / SG / se / SH / tw / th and
 * pe(x, y)), worked out in the pixels of that drawing. What is returned is as fractions (0..1) of the
 * drawing's own width and height, so that it can be drawn in percentages (ADR-0001: the frame is sized by
 * its max width and aspect-ratio, the inside follows it).
 */
export type LodgeSize = "narrow" | "wide"

/** A box as fractions of the drawing's width and height. */
export type FractionBox = { left: number; top: number; width: number; height: number }

type WallFace = "light" | "shade"

// Drawing sizes, the projection scale and the tree sizes, from the mock.
const SIZES: Record<
    LodgeSize,
    { width: number; height: number; scale: number; floorHeight: number; treeWidth: number; treeHeight: number }
> = {
    wide: { width: 1000, height: 780, scale: 0.8, floorHeight: 96, treeWidth: 70, treeHeight: 120 },
    narrow: { width: 358, height: 400, scale: 0.36, floorHeight: 46, treeWidth: 30, treeHeight: 52 },
}

// The stair tower rises above the rooftop terrace by just over half a floor.
const TOWER_HEIGHT_RATIO = 0.55
// The entrance sits in 1F's shade face; ratios of the face width / a floor height.
const DOOR = { inset: 0.44, width: 0.12, top: 0.3, height: 0.7 } as const
// The 2px frame is subtracted so that the leaf itself spans DOOR.height of a floor.
const DOOR_FRAME_PX = 2
// Entering zooms in five times, toward the door (Maze.dc.html 641: scale(5)).
const ENTER_SCALE = 5
// Wooden faces carry lit windows: four on the light face, three on the shade face (Maze.dc.html wins).
export const WINDOW_COUNTS: Record<WallFace, number> = { light: 4, shade: 3 }
// Ratios of the face width / a floor height.
const WINDOW = { inset: 0.05, top: 0.26, width: 0.1, height: 0.42 } as const
// The faces are box-border with a 2px edge (MAP_EDGE), and absolute children are placed in the padding box,
// so the windows are fractions of the face's inside.
const FACE_EDGE_PX = 2

// Conifers around the lodge [x, y, size, front?] and ridges behind it [x, y, w, h],
// as fractions of the drawing's width / height, from Maze.dc.html TREES / HILLS.
const TREES: ReadonlyArray<readonly [number, number, number, boolean]> = [
    [0.06, 0.3, 1.0, false],
    [0.14, 0.18, 0.8, false],
    [0.22, 0.07, 0.9, false],
    [0.31, 0.02, 0.7, false],
    [0.66, 0.01, 0.75, false],
    [0.76, 0.07, 0.95, false],
    [0.86, 0.19, 0.8, false],
    [0.92, 0.32, 1.0, false],
    [0.01, 0.48, 0.85, false],
    [0.93, 0.5, 0.9, false],
    [0.04, 0.7, 1.1, true],
    [0.13, 0.8, 0.9, true],
    [0.23, 0.86, 0.75, true],
    [0.78, 0.86, 0.8, true],
    [0.86, 0.76, 1.0, true],
    [0.93, 0.68, 0.85, true],
]
const HILLS: ReadonlyArray<readonly [number, number, number, number]> = [
    [-0.06, 0.04, 0.52, 0.56],
    [0.28, -0.03, 0.5, 0.5],
    [0.6, 0.06, 0.5, 0.52],
]

/** The floors that show walls, from the top floor down. The deck floor is the terrace alone. */
export const WALLED_FLOORS = [...FLOORS].reverse().filter((floor) => floor.material !== "deck")
// The entrance door goes on the 1F row of the shade face.
const DOOR_ROW = WALLED_FLOORS.findIndex((floor) => floor.id === findFloor("1f").id)
// The building and stair frames, kept in step with FloorMap by reading the same layout.
const { building, stairs } = layoutFloor(findFloor("1f"), [])

export type LodgeExteriorGeometry = {
    /** width / height of the drawing */
    aspectRatio: number
    hills: FractionBox[]
    trees: { box: FractionBox; front: boolean }[]
    terrace: FractionBox
    /** One box per walled floor, in the order of WALLED_FLOORS, for each face. */
    walls: Record<WallFace, FractionBox[]>
    /** The windows of a wooden face, as fractions of the inside of that face (within its 2px edge). */
    windows: Record<WallFace, FractionBox[]>
    towerWalls: Record<WallFace, FractionBox>
    towerTop: FractionBox
    door: FractionBox
}

function measure(size: LodgeSize) {
    const s = SIZES[size]
    const baseTop = (s.height - WALLED_FLOORS.length * s.floorHeight) / 2
    // pe(x, y) of Maze.dc.html: the top-down projection, scaled and moved into the drawing.
    const place = (point: Point): Point => {
        const projected = projectTopDown(point)
        return { x: s.width / 2 + projected.x * s.scale, y: baseTop + projected.y * s.scale }
    }
    const leftCorner = place({ x: building.x, y: building.y + building.h })
    const frontCorner = place({ x: building.x + building.w, y: building.y + building.h })
    const rightCorner = place({ x: building.x + building.w, y: building.y })
    const shadeWidth = rightCorner.x - frontCorner.x
    const doorInset = shadeWidth * DOOR.inset
    const doorWidth = shadeWidth * DOOR.width
    const doorHeight = s.floorHeight * DOOR.height - DOOR_FRAME_PX
    const doorTop = frontCorner.y + DOOR_ROW * s.floorHeight + s.floorHeight * DOOR.top - doorInset * 0.5
    return { s, place, leftCorner, frontCorner, rightCorner, doorInset, doorWidth, doorHeight, doorTop }
}

export function lodgeExteriorGeometry(size: LodgeSize): LodgeExteriorGeometry {
    const { s, place, leftCorner, frontCorner, rightCorner, doorInset, doorWidth, doorHeight, doorTop } = measure(size)
    const fraction = (box: { left: number; top: number; width: number; height: number }): FractionBox => ({
        left: box.left / s.width,
        top: box.top / s.height,
        width: box.width / s.width,
        height: box.height / s.height,
    })
    // A plate seen from above (Maze.dc.html plate): the rect scaled down, lifted off the roof.
    const plate = (rect: { x: number; y: number; w: number; h: number }, lift = 0) => {
        const center = place({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 })
        return fraction({
            left: center.x - (rect.w * s.scale) / 2,
            top: center.y - lift - (rect.h * s.scale) / 2,
            width: rect.w * s.scale,
            height: rect.h * s.scale,
        })
    }

    const faceEdge = {
        light: { left: leftCorner.x, width: frontCorner.x - leftCorner.x },
        shade: { left: frontCorner.x, width: rightCorner.x - frontCorner.x },
    } as const
    const wallRows = (face: WallFace): FractionBox[] =>
        WALLED_FLOORS.map((_, row) =>
            fraction({
                left: faceEdge[face].left,
                top: (face === "light" ? leftCorner.y : frontCorner.y) + row * s.floorHeight,
                width: faceEdge[face].width,
                height: s.floorHeight,
            })
        )

    const windowBoxes = (face: WallFace): FractionBox[] => {
        const faceWidth = faceEdge[face].width
        const count = WINDOW_COUNTS[face]
        const innerWidth = faceWidth - 2 * FACE_EDGE_PX
        const innerHeight = s.floorHeight - 2 * FACE_EDGE_PX
        return Array.from({ length: count }, (_, i) => ({
            left: ((faceWidth * (i + 0.5)) / count - faceWidth * WINDOW.inset) / innerWidth,
            top: (s.floorHeight * WINDOW.top) / innerHeight,
            width: (faceWidth * WINDOW.width) / innerWidth,
            height: (s.floorHeight * WINDOW.height) / innerHeight,
        }))
    }

    const towerLeft = place({ x: stairs.x, y: stairs.y + stairs.h })
    const towerFront = place({ x: stairs.x + stairs.w, y: stairs.y + stairs.h })
    const towerHeight = s.floorHeight * TOWER_HEIGHT_RATIO

    return {
        aspectRatio: s.width / s.height,
        hills: HILLS.map(([x, y, w, h]) => ({ left: x, top: y, width: w, height: h })),
        trees: TREES.map(([x, y, treeScale, front]) => ({
            box: fraction({
                left: x * s.width,
                top: y * s.height,
                width: s.treeWidth * treeScale,
                height: s.treeHeight * treeScale,
            }),
            front,
        })),
        terrace: plate(building),
        walls: { light: wallRows("light"), shade: wallRows("shade") },
        windows: { light: windowBoxes("light"), shade: windowBoxes("shade") },
        towerWalls: {
            light: fraction({
                left: towerLeft.x,
                top: towerLeft.y - towerHeight,
                width: towerFront.x - towerLeft.x,
                height: towerHeight,
            }),
            shade: fraction({
                left: towerFront.x,
                top: towerFront.y - towerHeight,
                width: rightCorner.x - towerFront.x,
                height: towerHeight,
            }),
        },
        towerTop: plate(stairs, towerHeight),
        door: fraction({
            left: faceEdge.shade.left + doorInset,
            top: doorTop,
            width: doorWidth,
            height: doorHeight,
        }),
    }
}

/**
 * Where entering zooms to: the centre of the entrance door as fractions (0..1) of the drawing, and how far
 * (Maze.dc.html 638: X.org = cB.x + ddx + dw / 2, dty + dh / 2 - dw * 0.25).
 */
export function lodgeEntrance(size: LodgeSize): { origin: Point; scale: number } {
    const { s, frontCorner, doorInset, doorWidth, doorHeight, doorTop } = measure(size)
    return {
        origin: {
            x: (frontCorner.x + doorInset + doorWidth / 2) / s.width,
            y: (doorTop + doorHeight / 2 - doorWidth * 0.25) / s.height,
        },
        scale: ENTER_SCALE,
    }
}
