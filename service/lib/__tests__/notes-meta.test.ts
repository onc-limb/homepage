import { describe, expect, it } from "vitest"

import { parseNoteSources } from "@/lib/notes"
import { noteMetaDescription, resolveNotePage } from "@/lib/notes-meta"
import { bookSource, thoughtSource } from "./note-sources"

/**
 * Note detail contract tests (pure functions).
 *
 * - resolveNotePage(notes, id) returns found (with prev / next in the given order) or missing.
 *   It only looks at the notes it is given: the published ones of one list, in the order of the list page.
 * - noteMetaDescription(note) is built from the author (book) or the topics (note) and the title, never from
 *   the body, and leaves no separator at its ends when the author or the topics are empty.
 */

const NOTES = parseNoteSources([
    thoughtSource({ id: "oldest", updatedAt: "2026-01-01T00:00:00+09:00" }),
    thoughtSource({ id: "newest", updatedAt: "2026-03-01T00:00:00+09:00" }),
    thoughtSource({ id: "middle", updatedAt: "2026-02-01T00:00:00+09:00" }),
])
const [newest, middle, oldest] = NOTES

describe("resolveNotePage", () => {
    it.each([
        { at: "first", note: newest, prev: undefined, next: middle },
        { at: "middle", note: middle, prev: newest, next: oldest },
        { at: "last", note: oldest, prev: middle, next: undefined },
    ])("gives the neighbours in the given order for the $at note", ({ note, prev, next }) => {
        expect(resolveNotePage(NOTES, note.id)).toEqual({ kind: "found", note, prev, next })
    })

    it("gives no neighbour for the only note", () => {
        expect(resolveNotePage([middle], "middle")).toEqual({ kind: "found", note: middle })
    })

    it("is missing for an id that is not in the notes", () => {
        expect(resolveNotePage(NOTES, "unknown")).toEqual({ kind: "missing" })
        expect(resolveNotePage([], "middle")).toEqual({ kind: "missing" })
    })
})

describe("noteMetaDescription", () => {
    const body = "<!--\npublisher: null\n-->\n\n## 感想\n\n**強調**"

    it.each([
        { what: "a book", source: bookSource({ id: "a", title: "題", author: "著者", topics: ["設計"], body }), expected: "著者 · 題" },
        { what: "a book without an author", source: bookSource({ id: "a", title: "題", author: "", body }), expected: "題" },
        { what: "a note", source: thoughtSource({ id: "a", title: "題", topics: ["設計", "命名"], body }), expected: "設計 · 命名 · 題" },
        { what: "a note without topics", source: thoughtSource({ id: "a", title: "題", body }), expected: "題" },
    ])("describes $what", ({ source, expected }) => {
        const [note] = parseNoteSources([source])
        expect(noteMetaDescription(note)).toBe(expected)
    })
})
