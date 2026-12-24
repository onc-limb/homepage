import matter from "gray-matter"
import fs from "node:fs"
import path from "node:path"
import { describe, it, expect } from "vitest"
import { ZodError } from "zod"

import {
    getBookNotes,
    getNotes,
    getThoughtNotes,
    isBookNote,
    isThoughtNote,
    NoteFrontmatterError,
    NoteIdError,
    NoteLocationError,
    NoteYamlError,
    parseNoteSource,
    parseNoteSources,
    type NoteSource,
} from "@/lib/notes"

/**
 * lib/notes contract tests.
 *
 * The md under docs/notes/thoughts and docs/notes/books are read with the
 * require.context key (./thoughts/<file>.md or ./books/<file>.md). The folder
 * decides the schema, so a kind that does not match its folder fails, and a md
 * outside the two folders fails. Every md is checked, the ones with
 * publish: false too, and only the published ones are returned with their body,
 * newest updatedAt first, then id, then kind. In tests require.context is a stub
 * with no keys (vitest.config.ts), so the content is checked by passing sources
 * to the pure functions, and the real folders are read with fs.
 */

const NOTES_ROOT = path.resolve(__dirname, "../../docs/notes")

type Frontmatter = {
    id: string
    kind: string
    updatedAt?: string
    publish?: boolean
    extra?: string[]
}

function md(frontmatter: string[], body = "## 本文\n\n書いたこと。\n"): string {
    return `---\n${frontmatter.join("\n")}\n---\n${body}`
}

function frontmatterLines({ id, kind, updatedAt = "2026-01-02T00:00:00+09:00", publish = true, extra = [] }: Frontmatter) {
    return [
        `id: ${id}`,
        `title: title ${id}`,
        `kind: ${kind}`,
        "topics:",
        "    - 設計",
        'createdAt: "2026-01-01T00:00:00+09:00"',
        `updatedAt: "${updatedAt}"`,
        `publish: ${publish}`,
        ...(kind === "book" ? ["author: 著者"] : []),
        ...extra,
    ]
}

function thoughtSource(id: string, options: Omit<Frontmatter, "id" | "kind"> = {}): NoteSource {
    return { key: `./thoughts/${id}.md`, raw: md(frontmatterLines({ id, kind: "thought", ...options })) }
}

function bookSource(id: string, options: Omit<Frontmatter, "id" | "kind"> = {}): NoteSource {
    return { key: `./books/${id}.md`, raw: md(frontmatterLines({ id, kind: "book", ...options })) }
}

/** Throws what parseNoteSource throws, so the test can look at the error itself. */
function parseError(source: NoteSource): unknown {
    try {
        parseNoteSource(source)
    } catch (error) {
        return error
    }
    throw new Error("parseNoteSource did not throw")
}

describe("parseNoteSource()", () => {
    it("turns a thought md into the typed note with its body", () => {
        expect(parseNoteSource(thoughtSource("first"))).toEqual({
            id: "first",
            title: "title first",
            kind: "thought",
            topics: ["設計"],
            createdAt: "2026-01-01T00:00:00+09:00",
            updatedAt: "2026-01-02T00:00:00+09:00",
            publish: true,
            body: "## 本文\n\n書いたこと。\n",
        })
    })

    it("turns a book md into the typed note with the book keys and its body", () => {
        const source = bookSource("a-book", {
            extra: ['isbn: "9784000000000"', "officialUrl: https://example.com/book", 'readAt: "2025-12-31T00:00:00+09:00"'],
        })
        expect(parseNoteSource(source)).toEqual({
            id: "a-book",
            title: "title a-book",
            kind: "book",
            topics: ["設計"],
            createdAt: "2026-01-01T00:00:00+09:00",
            updatedAt: "2026-01-02T00:00:00+09:00",
            publish: true,
            author: "著者",
            isbn: "9784000000000",
            officialUrl: "https://example.com/book",
            readAt: "2025-12-31T00:00:00+09:00",
            body: "## 本文\n\n書いたこと。\n",
        })
    })

    it("does not put the frontmatter into the body nor check key: value lines in the body", () => {
        const source = { key: "./thoughts/x.md", raw: md(frontmatterLines({ id: "x", kind: "thought" }), "tags: a\n\nauthor: b\n") }
        const note = parseNoteSource(source)
        expect(note.body).toBe("tags: a\n\nauthor: b\n")
        expect(note.body).not.toMatch(/^title:/m)
    })

    it.each([
        ["a book md in the thoughts folder", { key: "./thoughts/x.md", raw: bookSource("x").raw }],
        ["a thought md in the books folder", { key: "./books/x.md", raw: thoughtSource("x").raw }],
    ])("throws NoteFrontmatterError pointing at kind for %s", (_label, source) => {
        const error = parseError(source)
        expect(error).toBeInstanceOf(NoteFrontmatterError)
        const issues = ((error as NoteFrontmatterError).cause as ZodError).issues
        expect(issues.length).toBeGreaterThan(0)
        expect(issues.some((issue) => issue.path[0] === "kind")).toBe(true)
    })

    it.each([
        ["an unknown key", thoughtSource("x", { extra: ["tags:", "    - a"] })],
        ["a book key on a thought", thoughtSource("x", { extra: ["author: 著者"] })],
        ["a string instead of a boolean", { key: "./thoughts/x.md", raw: thoughtSource("x").raw.replace("publish: true", 'publish: "true"') }],
        ["a string instead of a list", { key: "./thoughts/x.md", raw: thoughtSource("x").raw.replace("topics:\n    - 設計", "topics: 設計") }],
        ["an unquoted date", { key: "./thoughts/x.md", raw: thoughtSource("x").raw.replace('updatedAt: "2026-01-02T00:00:00+09:00"', "updatedAt: 2026-01-02") }],
        ["a book without author", { key: "./books/x.md", raw: bookSource("x").raw.replace("author: 著者\n", "") }],
        ["an unquoted number as isbn", bookSource("x", { extra: ["isbn: 9784000000000"] })],
    ])("throws NoteFrontmatterError for %s", (_label, source) => {
        expect(() => parseNoteSource(source)).toThrow(NoteFrontmatterError)
    })

    it("names the md and keeps the zod error as the cause", () => {
        const error = parseError(thoughtSource("broken", { extra: ["tags:", "    - a"] }))
        expect(error).toBeInstanceOf(NoteFrontmatterError)
        expect(error).toBeInstanceOf(Error)
        const frontmatterError = error as NoteFrontmatterError
        expect(frontmatterError.name).toBe("NoteFrontmatterError")
        expect(frontmatterError.file).toBe("./thoughts/broken.md")
        expect(frontmatterError.message).toContain("./thoughts/broken.md")
        expect(frontmatterError.message).toContain("tags")
        expect(frontmatterError.cause).toBeInstanceOf(ZodError)
        const issues = (frontmatterError.cause as ZodError).issues
        expect(issues).toHaveLength(1)
        expect(issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["tags"], path: [] })
    })

    it.each(["./x.md", "./notes/x.md", "./thought/x.md", "./thoughts/sub/x.md", "./books/sub/x.md"])(
        "throws NoteLocationError for a md outside the two folders: %s",
        (key) => {
            const error = parseError({ key, raw: thoughtSource("x").raw })
            expect(error).toBeInstanceOf(NoteLocationError)
            expect(error).toBeInstanceOf(Error)
            const locationError = error as NoteLocationError
            expect(locationError.name).toBe("NoteLocationError")
            expect(locationError.file).toBe(key)
            expect(locationError.message).toContain(key)
        },
    )
})

describe("parseNoteSource() on the id and the YAML", () => {
    it.each([
        ["thoughts", { key: "./thoughts/b.md", raw: thoughtSource("a").raw }],
        ["books", { key: "./books/b.md", raw: bookSource("a").raw }],
    ])("throws NoteIdError when the id differs from the file name in %s", (_folder, source) => {
        // A copied template with its id left unchanged would give two notes the same URL
        const error = parseError(source)
        expect(error).toBeInstanceOf(NoteIdError)
        expect((error as NoteIdError).file).toBe(source.key)
        expect((error as NoteIdError).message).toContain('"a"')
        expect((error as NoteIdError).message).toContain('"b"')
    })

    it("throws NoteYamlError naming the file when the frontmatter YAML cannot be read", () => {
        const key = "./thoughts/broken.md"
        const error = parseError({ key, raw: "---\nid: broken\ntitle: [unclosed\n---\n本文\n" })
        expect(error).toBeInstanceOf(NoteYamlError)
        expect((error as NoteYamlError).file).toBe(key)
        expect((error as NoteYamlError).message).toContain(key)
    })
})

describe("parseNoteSources()", () => {
    it("returns only the published notes", () => {
        const notes = parseNoteSources([
            thoughtSource("public-thought"),
            thoughtSource("private-thought", { publish: false }),
            bookSource("public-book"),
            bookSource("private-book", { publish: false }),
        ])
        expect(notes.map((note) => note.id).sort()).toEqual(["public-book", "public-thought"])
        expect(notes.every((note) => note.publish)).toBe(true)
    })

    it("checks an unpublished md too and fails on a broken one", () => {
        expect(() =>
            parseNoteSources([thoughtSource("ok"), thoughtSource("broken", { publish: false, extra: ["tags:", "    - a"] })]),
        ).toThrow(NoteFrontmatterError)
        expect(() =>
            parseNoteSources([{ key: "./books/misplaced.md", raw: thoughtSource("misplaced", { publish: false }).raw }]),
        ).toThrow(NoteFrontmatterError)
        expect(() => parseNoteSources([{ key: "./misplaced.md", raw: thoughtSource("misplaced", { publish: false }).raw }])).toThrow(
            NoteLocationError,
        )
    })

    // The file has the same name as the id where a file name can, so only the shape of the id is wrong
    it.each([
        ["Japanese", "日本語", "日本語"],
        ["a space", "a b", "a b"],
        ["a slash", "a/b", "b"],
        ["a dot", "a.b", "a.b"],
        ["an underscore", "a_b", "a_b"],
        ["nothing", '""', "x"],
    ])("names the file and the id for an unpublished md whose id has %s", (_label, id, fileName) => {
        for (const [folder, source] of [["thoughts", thoughtSource], ["books", bookSource]] as const) {
            const key = `./${folder}/${fileName}.md`
            const parse = () => parseNoteSources([{ key, raw: source(id, { publish: false }).raw }])
            expect(parse, key).toThrow(NoteFrontmatterError)
            expect(parse, key).toThrow(`${key}: invalid frontmatter: id `)
        }
    })

    it("orders newest updatedAt first, then id, then kind, whatever the input order", () => {
        // the +09:00 date is the older one in time but the larger one as a string
        const sources = [
            thoughtSource("old", { updatedAt: "2025-01-01T00:00:00+09:00" }),
            thoughtSource("b-tie", { updatedAt: "2026-07-14T19:55:38+09:00" }),
            bookSource("shared", { updatedAt: "2026-07-14T19:55:38+09:00" }),
            thoughtSource("shared", { updatedAt: "2026-07-14T19:55:38+09:00" }),
            thoughtSource("a-tie", { updatedAt: "2026-07-14T19:55:38+09:00" }),
            thoughtSource("tz-later-string", { updatedAt: "2026-09-02T01:00:00+09:00" }),
            bookSource("utc-later-time", { updatedAt: "2026-09-01T20:00:00Z" }),
        ]
        const expected = [
            ["book", "utc-later-time"],
            ["thought", "tz-later-string"],
            ["thought", "a-tie"],
            ["thought", "b-tie"],
            ["book", "shared"],
            ["thought", "shared"],
            ["thought", "old"],
        ]
        const order = (input: NoteSource[]) => parseNoteSources(input).map((note) => [note.kind, note.id])
        expect(order(sources)).toEqual(expected)
        expect(order([...sources].reverse())).toEqual(expected)
        expect(order([...sources.slice(3), ...sources.slice(0, 3)])).toEqual(expected)
    })

    it("does not reorder its input", () => {
        const sources = [thoughtSource("old", { updatedAt: "2025-01-01T00:00:00+09:00" }), thoughtSource("new")]
        const input = [...sources]
        parseNoteSources(input)
        expect(input).toEqual(sources)
    })

    it("reads a source given twice under the same key once", () => {
        // webpack の require.context が同じファイルを複数回返す場合がある（skills.ts のコメント）
        const source = thoughtSource("twice")
        expect(parseNoteSources([source, source])).toHaveLength(1)
    })

    it("keeps a thought and a book that share an id", () => {
        const notes = parseNoteSources([thoughtSource("same"), bookSource("same")])
        expect(notes.map((note) => note.kind)).toEqual(["book", "thought"])
    })

    it("returns nothing for no sources", () => {
        expect(parseNoteSources([])).toEqual([])
    })
})

describe("isThoughtNote() and isBookNote()", () => {
    const notes = parseNoteSources([
        thoughtSource("t-new", { updatedAt: "2026-03-01T00:00:00+09:00" }),
        bookSource("b-mid", { updatedAt: "2026-02-01T00:00:00+09:00" }),
        thoughtSource("t-old", { updatedAt: "2026-01-01T00:00:00+09:00" }),
        bookSource("b-old", { updatedAt: "2025-01-01T00:00:00+09:00" }),
    ])

    it("pick only the thoughts, keeping the order", () => {
        const thoughts = notes.filter(isThoughtNote)
        expect(thoughts.map((note) => note.id)).toEqual(["t-new", "t-old"])
        expect(thoughts.every((note) => note.kind === "thought")).toBe(true)
    })

    it("pick only the books, keeping the order", () => {
        const books = notes.filter(isBookNote)
        expect(books.map((note) => note.id)).toEqual(["b-mid", "b-old"])
        // the guard narrows the type, so the book keys are readable
        expect(books.map((note) => note.author)).toEqual(["著者", "著者"])
    })
})

describe("getNotes(), getThoughtNotes() and getBookNotes()", () => {
    // In tests require.context has no keys (vitest.config.ts), so these show the wiring only.
    it("return lists without reading anything under the stub", () => {
        expect(getNotes()).toEqual([])
        expect(getThoughtNotes()).toEqual([])
        expect(getBookNotes()).toEqual([])
    })
})

describe("the real md under docs/notes", () => {
    it.each(["thoughts", "books"])("has the %s folder", (folder) => {
        expect(fs.statSync(path.join(NOTES_ROOT, folder)).isDirectory()).toBe(true)
    })

    it("parses every md in the folders without an error", () => {
        // Given: docs/notes 配下の本物の md（require.context と同じ ./<folder>/<file>.md のキー）
        const sources = fs
            .readdirSync(NOTES_ROOT, { recursive: true, encoding: "utf-8" })
            .filter((file) => file.endsWith(".md"))
            .map((file) => ({
                key: `./${file.split(path.sep).join("/")}`,
                raw: fs.readFileSync(path.join(NOTES_ROOT, file), "utf-8"),
            }))
        // The template puts a comment after publish, so count through the YAML, not the raw line.
        const published = sources.filter(({ raw }) => matter(raw).data.publish === true)

        // When / Then: 不正な md があれば失敗し、公開されたものだけが返る
        const notes = parseNoteSources(sources)
        expect(notes).toHaveLength(published.length)
    })
})
