import { expect } from "vitest"

import { findFloor, findGroup, floorTitle, visibleGroups, type FloorId, type GroupSlug } from "@/lib/building/floors"
import { layoutFloor, type FloorLayout, type LayoutEntry } from "@/lib/building/layout"
import { categoryLabels, type SkillCategory } from "@/lib/skills-meta"

import { peekBands, precedes } from "./render"

/**
 * Shared reading and expectations for PeekBand, used by its own tests and by the page tests.
 *
 * DOM hooks (plan): the band root carries data-part="peek-band"; the map inside is FloorMap
 * ([data-floor][data-material], rooms data-part="room" in layout order, labels data-part="label");
 * the place is the one <p> outside aria-hidden; the doors are the band's links.
 */

/** The separator of the place line (order.md AC-1 / AC-2). */
export const PEEK_SEPARATOR = " › "

export type PeekReading = {
    line: string
    doors: Array<[string, string | null]>
    selected: boolean[]
    labels: string[]
}

export type ExpectedPeek = PeekReading

const insideHidden = (el: Element, stop: Element): boolean => {
    for (let cur: Element | null = el; cur && cur !== stop; cur = cur.parentElement) {
        if (cur.getAttribute("aria-hidden") === "true") return true
    }
    return stop.getAttribute("aria-hidden") === "true"
}

/** The floor map drawn inside a band. */
export function peekMap(band: Element): HTMLElement {
    const maps = band.querySelectorAll<HTMLElement>("[data-floor][data-material]")
    expect(maps, "one map in the peek band").toHaveLength(1)
    return maps[0]
}

/** The place line: the only <p> of the band that assistive technology reads. */
export function peekLine(band: Element): HTMLElement {
    const lines = Array.from(band.querySelectorAll<HTMLElement>("p")).filter((p) => !insideHidden(p, band))
    expect(lines, "one readable place line").toHaveLength(1)
    return lines[0]
}

/** What a band shows: the place line, the doors (text and href), the selected rooms and the labels. */
export function readPeek(band: Element): PeekReading {
    const map = peekMap(band)
    return {
        line: peekLine(band).textContent ?? "",
        doors: Array.from(band.querySelectorAll("a")).map((a) => [(a.textContent ?? "").trim(), a.getAttribute("href")]),
        selected: Array.from(map.querySelectorAll('[data-part="room"]')).map(
            (room) => room.getAttribute("data-selected") === "true",
        ),
        labels: Array.from(map.querySelectorAll('[data-part="label"]')).map((label) => label.textContent ?? ""),
    }
}

/** The layout of `floor` from the papers, as a page's server side builds it (expected values of the page tests). */
export function layoutOn(floor: FloorId, entries: readonly LayoutEntry[]): FloorLayout {
    return layoutFloor(findFloor(floor), entries.filter((entry) => entry.floor === floor))
}

const backDoor = (slug: GroupSlug): [string, string] => {
    const floor = findFloor(findGroup(slug).floor)
    return [`${floor.label} へ戻る`, floor.url]
}

/** A group page: every room of the group selected, no labels, the floor title and the group name,
 *  the door back to the floor and the doors to the other groups shown on the floor. */
export function groupPeek(slug: GroupSlug, layout: FloorLayout): ExpectedPeek {
    const group = findGroup(slug)
    const floor = findFloor(group.floor)
    return {
        line: [floorTitle(floor), group.name].join(PEEK_SEPARATOR),
        doors: [
            backDoor(slug),
            ...visibleGroups(floor, layout.rooms)
                .filter((g) => g.slug !== slug)
                .map((g): [string, string] => [g.name, g.url]),
        ],
        selected: layout.rooms.map((room) => room.group === slug),
        labels: [],
    }
}

/** A detail page: only `roomId` selected with its name as the label, the path down to the title
 *  (with the category for the groups whose rooms are categories), the door to the list and back. */
export function detailPeek(slug: GroupSlug, layout: FloorLayout, roomId: string, title: string): ExpectedPeek {
    const group = findGroup(slug)
    const floor = findFloor(group.floor)
    const room = layout.rooms.find((r) => r.id === roomId)
    expect(room, `room ${roomId} on ${layout.floor}`).toBeDefined()
    const category = group.roomName === null ? [categoryLabels[roomId as SkillCategory]] : []
    expect(category.every((label) => label !== undefined), `category label of ${roomId}`).toBe(true)
    return {
        line: [floor.label, group.name, ...category, title].join(PEEK_SEPARATOR),
        doors: [[`${group.name}の一覧へ`, group.url], backDoor(slug)],
        selected: layout.rooms.map((r) => r.id === roomId),
        labels: [room!.name],
    }
}

/** A page with one peek band above the `$ command` line, which is above the h1. */
export function expectPeekBandFirst(main: Element, command: Element, expected: ExpectedPeek): HTMLElement {
    const bands = peekBands(main)
    expect(bands, "one peek band").toHaveLength(1)
    const band = bands[0]
    const h1 = main.querySelector("h1")
    expect(h1, "h1").not.toBeNull()
    expect(band.contains(command), "the command is outside the band").toBe(false)
    expect(precedes(band, command), "peek band before the command").toBe(true)
    expect(precedes(command, h1!), "command before the h1").toBe(true)
    expect(readPeek(band)).toEqual(expected)
    return band
}
