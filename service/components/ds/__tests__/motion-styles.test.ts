import { describe, expect, it } from "vitest"

import { readSpec } from "@/lib/__tests__/design-system-spec"

import {
    DOOR_OPEN_TRANSITION,
    ENTRANCE_FADE_TRANSITION,
    FLOOR_MOVE_TRANSITION,
    LODGE_ENTER_MS,
    LODGE_ZOOM_TRANSITION,
    PREFERS_REDUCED_MOTION_QUERY,
    ROOM_TRANSITION,
    STAIRS_COVER_MS,
    STAIRS_COVER_TRANSITION,
} from "../motion-styles"
import { parseTransition } from "./transition"

/**
 * Contract tests for the named motion values (components/ds/motion-styles.ts).
 *
 * Durations and easings of transitions are not written where they are used: they live here, by name.
 *   room / floor move: the values FloorMap and InfoCenter used before (kept as they were)
 *   entering the lodge (Maze.dc.html 637-640): zoom to the door 1.1s cubic-bezier(.5,0,.3,1),
 *     the door leaf opens .35s after .35s, the first screen fades .4s after .85s
 *   LODGE_ENTER_MS: when the last of the three ends
 *
 * Reference: order.md AC-6・制約（動きの時間と緩急）・入る動き
 */

describe("motion-styles", () => {
    it("keeps the room transition FloorMap had: background and border colours over .3s", () => {
        expect(parseTransition(ROOM_TRANSITION)).toEqual([
            { property: "background-color", durationMs: 300, delayMs: 0, easing: null },
            { property: "border-color", durationMs: 300, delayMs: 0, easing: null },
        ])
    })

    it("keeps the floor move InfoCenter had: transform over .6s with cubic-bezier(.2,.7,.2,1)", () => {
        expect(parseTransition(FLOOR_MOVE_TRANSITION)).toEqual([
            { property: "transform", durationMs: 600, delayMs: 0, easing: "cubic-bezier(0.2,0.7,0.2,1)" },
        ])
    })

    it("zooms to the door over 1.1s with cubic-bezier(.5,0,.3,1)", () => {
        expect(parseTransition(LODGE_ZOOM_TRANSITION)).toEqual([
            { property: "transform", durationMs: 1100, delayMs: 0, easing: "cubic-bezier(0.5,0,0.3,1)" },
        ])
    })

    it("opens the door while zooming: .35s after .35s", () => {
        expect(parseTransition(DOOR_OPEN_TRANSITION)).toEqual([
            { property: "transform", durationMs: 350, delayMs: 350, easing: null },
        ])
    })

    it("fades the first screen at the end: .4s after .85s", () => {
        expect(parseTransition(ENTRANCE_FADE_TRANSITION)).toEqual([
            { property: "opacity", durationMs: 400, delayMs: 850, easing: null },
        ])
    })

    it("ends entering when the last of the three motions ends", () => {
        const ends = [LODGE_ZOOM_TRANSITION, DOOR_OPEN_TRANSITION, ENTRANCE_FADE_TRANSITION]
            .flatMap(parseTransition)
            .map((t) => t.delayMs + t.durationMs)
        expect(LODGE_ENTER_MS).toBe(Math.max(...ends))
    })

    it("covers the walk and uncovers it on the stairs over .25s each, as the spec says", () => {
        expect(parseTransition(STAIRS_COVER_TRANSITION)).toEqual([
            { property: "opacity", durationMs: 250, delayMs: 0, easing: null },
        ])
        expect(STAIRS_COVER_MS).toBe(250)
        const seconds = readSpec().match(/^\|[^|]*`STAIRS_COVER_TRANSITION`[^|]*\|\s*([\d.]+) 秒\s*\|/m)?.[1]
        expect(Number(seconds) * 1000).toBe(STAIRS_COVER_MS)
    })

    it("names the reduced-motion media query", () => {
        expect(PREFERS_REDUCED_MOTION_QUERY.replace(/\s+/g, "")).toBe("(prefers-reduced-motion:reduce)")
    })
})
