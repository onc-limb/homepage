// 歩きの続き（階・場所・向き・視点）の検査と読み書き。保存した値は書き換えられるので、読むたびに確かめる。

import type { FloorId } from "../building/floors"
import type { Point } from "../building/layout"
import type { View } from "./motion"
import { isBlocked, type World } from "./world"

export interface WalkSave {
    floor: FloorId
    position: Point
    facing: Point
    view: View
}

const KEY = "onclimb-walk"
const UNIT_TOLERANCE = 1e-6

const isPoint = (value: unknown): value is Point => {
    const { x, y } = (value ?? {}) as Partial<Point>
    return Number.isFinite(x) && Number.isFinite(y)
}

export function parseWalkSave(text: string | null, worlds: ReadonlyMap<FloorId, World>): WalkSave | null {
    let value: Partial<WalkSave>
    try {
        value = JSON.parse(text ?? "null") ?? {}
    } catch {
        return null
    }
    const { floor, position, facing, view } = value
    const world = floor && worlds.get(floor)
    if (!world || !isPoint(position) || !isPoint(facing) || (view !== "above" && view !== "inside")) return null
    // 建物の外には壁も物も無いので、isBlocked だけでは断れない
    const { x, y, w, h } = world.building
    const inside = position.x >= x && position.x <= x + w && position.y >= y && position.y <= y + h
    if (!inside || isBlocked(world, position)) return null
    if (Math.abs(Math.hypot(facing.x, facing.y) - 1) > UNIT_TOLERANCE) return null
    return { floor, position: { x: position.x, y: position.y }, facing: { x: facing.x, y: facing.y }, view }
}

export function readWalkSave(worlds: ReadonlyMap<FloorId, World>): WalkSave | null {
    try {
        return parseWalkSave(sessionStorage.getItem(KEY), worlds)
    } catch {
        // 保存が使えない環境では、続きが無いものとして歩く
        return null
    }
}

export function writeWalkSave(save: WalkSave): void {
    try {
        sessionStorage.setItem(KEY, JSON.stringify(save))
    } catch {
        // 続きは便利なだけなので、残せなくても歩ける
    }
}
