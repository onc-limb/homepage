// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { findFloor, type FloorId } from "@/lib/building/floors"
import { layoutFloor } from "@/lib/building/layout"
import { buildProps } from "@/lib/walk/props"
import { parseWalkSave, readWalkSave, writeWalkSave, type WalkSave } from "@/lib/walk/save"
import { buildWorld, isBlocked, type World } from "@/lib/walk/world"

/** 続きの値の検査と読み書きの contract tests. Reference: order.md AC-8・AC-9, Issue #414 */

const layout = layoutFloor(findFloor("1f"), [])
const props = buildProps(layout, [])
const world = buildWorld(layout, props.map(({ rect }) => rect))
const WORLDS: ReadonlyMap<FloorId, World> = new Map([["1f", world]])
const { rect: desk } = props.find(({ kind }) => kind === "desk")!
const SAVE: WalkSave = { floor: "1f", position: { x: 400, y: 260 }, facing: { x: Math.cos(1), y: Math.sin(1) }, view: "inside" }
const OUTSIDE = { x: -100, y: 260 }

beforeEach(() => sessionStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe("parseWalkSave", () => {
    it.each<WalkSave["view"]>(["above", "inside"])("takes a good value in the view %s", (view) => {
        expect(parseWalkSave(JSON.stringify({ ...SAVE, view }), WORLDS)).toEqual({ ...SAVE, view })
    })

    it.each<[string, string | null]>([
        ["nothing", null],
        ["an empty text", ""],
        ["a text that is not JSON", "{"],
        ["null", "null"],
        ["an empty object", "{}"],
    ])("refuses %s", (_, text) => {
        expect(parseWalkSave(text, WORLDS)).toBeNull()
    })

    it.each<[string, Record<string, unknown>]>([
        ["an unknown floor", { floor: "9f" }],
        ["no position", { position: undefined }],
        ["a position in words", { position: { x: "400", y: 260 } }],
        ["a position without a number", { position: { x: 400, y: null } }],
        ["a place in a wall", { position: { x: 0, y: 260 } }],
        ["a place in a prop", { position: { x: desk.x + desk.w / 2, y: desk.y + desk.h / 2 } }],
        ["no facing", { facing: undefined }],
        ["a facing in words", { facing: { x: "1", y: 0 } }],
        ["a facing shorter than 1", { facing: { x: 0.5, y: 0 } }],
        ["a facing longer than 1", { facing: { x: 1, y: 1 } }],
        ["an unknown view", { view: "side" }],
        ["no view", { view: undefined }],
    ])("refuses %s", (_, broken) => {
        expect(parseWalkSave(JSON.stringify({ ...SAVE, ...broken }), WORLDS)).toBeNull()
    })

    it("refuses a place outside the building, where nothing blocks", () => {
        expect(isBlocked(world, OUTSIDE)).toBe(false)
        expect(parseWalkSave(JSON.stringify({ ...SAVE, position: OUTSIDE }), WORLDS)).toBeNull()
    })
})

describe("sessionStorage", () => {
    it("reads what was written, under a key of this site", () => {
        expect(readWalkSave(WORLDS)).toBeNull()
        writeWalkSave(SAVE)
        expect(readWalkSave(WORLDS)).toEqual(SAVE)
        expect(Object.keys(sessionStorage)).toEqual([expect.stringMatching(/^onclimb-/)])
    })

    it("neither reads nor throws when it is blocked", () => {
        writeWalkSave(SAVE)
        vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
            throw new Error("blocked")
        })
        expect(() => sessionStorage).toThrow("blocked")
        expect(() => writeWalkSave(SAVE)).not.toThrow()
        expect(readWalkSave(WORLDS)).toBeNull()
    })
})
