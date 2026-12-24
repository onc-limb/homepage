import fs from "node:fs"
import path from "node:path"
import matter from "gray-matter"
import { describe, expect, it } from "vitest"
import type { z } from "zod"
import { bookFrontmatterSchema, noteFrontmatterSchema, thoughtFrontmatterSchema } from "./notes"

/**
 * Note frontmatter contract tests.
 *
 * The md under service/docs/notes/thoughts and service/docs/notes/books share
 * id, title, kind (thought | book), topics (a list of strings), createdAt,
 * updatedAt and publish (a boolean). Only a book has author (required), isbn,
 * officialUrl and readAt (optional). An unknown key or a value of the wrong
 * type fails, so the book keys are unknown keys for a thought. Nothing is
 * coerced or filled in. The id becomes the URL, so it is one or more ASCII letters,
 * digits and hyphens. The templates under service/docs/templates pass the
 * schema of their kind.
 */

const SERVICE_ROOT = path.resolve(__dirname, "../..")
const REPO_ROOT = path.resolve(SERVICE_ROOT, "..")
const TEMPLATES_ROOT = path.join(SERVICE_ROOT, "docs/templates")

const COMMON_REQUIRED_KEYS = ["id", "title", "kind", "topics", "createdAt", "updatedAt", "publish"] as const
const BOOK_ONLY_KEYS = ["author", "isbn", "officialUrl", "readAt"] as const

/** Only the keys a thought needs. */
const thought = {
    id: "sample-thought",
    title: "サンプルのノート",
    kind: "thought",
    topics: ["設計"],
    createdAt: "2026-01-01T00:00:00+09:00",
    updatedAt: "2026-01-02T00:00:00+09:00",
    publish: true,
}

/** Only the keys a book needs. */
const book = {
    id: "sample-book",
    title: "サンプルの本",
    kind: "book",
    topics: [],
    createdAt: "2026-01-01T00:00:00+09:00",
    updatedAt: "2026-01-02T00:00:00+09:00",
    publish: false,
    author: "著者",
}

/** Every key a book may have. */
const fullBook = {
    ...book,
    isbn: "9784000000000",
    officialUrl: "https://example.com/book",
    readAt: "2025-12-31T00:00:00+09:00",
}

/**
 * Where each issue points. zod reports an unknown key on its parent object
 * (path) with the key names in keys, so the key is appended to the path.
 */
function issuePaths(schema: z.ZodType, input: unknown) {
    const result = schema.safeParse(input)
    expect(result.success).toBe(false)
    if (result.success) return []
    return result.error.issues.flatMap((issue) =>
        issue.code === "unrecognized_keys" ? issue.keys.map((key) => [...issue.path, key]) : [issue.path],
    )
}

/** Wrong types shared by both kinds, written as the key they break and the override. */
const COMMON_WRONG_TYPES: [string, Record<string, unknown>][] = [
    ["id", { id: 1 }],
    ["title", { title: 1 }],
    ["topics", { topics: "設計" }],
    ["topics", { topics: [1] }],
    ["createdAt", { createdAt: new Date("2026-01-01T00:00:00Z") }],
    ["createdAt", { createdAt: "not a date" }],
    ["updatedAt", { updatedAt: new Date("2026-01-01T00:00:00Z") }],
    ["updatedAt", { updatedAt: "not a date" }],
    ["publish", { publish: "true" }],
    ["publish", { publish: 1 }],
]

describe("thoughtFrontmatterSchema", () => {
    it("accepts the common keys and keeps the values as they are", () => {
        const result = thoughtFrontmatterSchema.safeParse(thought)
        expect(result.success).toBe(true)
        if (result.success) expect(result.data).toEqual(thought)
    })

    it("accepts an empty topics list", () => {
        expect(thoughtFrontmatterSchema.safeParse({ ...thought, topics: [] }).success).toBe(true)
    })

    it.each(COMMON_REQUIRED_KEYS)("rejects the frontmatter without %s", (key) => {
        const { [key]: _omitted, ...rest } = thought
        expect(issuePaths(thoughtFrontmatterSchema, rest)).toEqual([[key]])
    })

    it.each(COMMON_WRONG_TYPES)("rejects a wrong type of %s", (key, override) => {
        const paths = issuePaths(thoughtFrontmatterSchema, { ...thought, ...override })
        expect(paths.length).toBeGreaterThan(0)
        for (const p of paths) expect(p[0]).toBe(key)
    })

    it("rejects kind: book", () => {
        expect(issuePaths(thoughtFrontmatterSchema, { ...thought, kind: "book" })).toEqual([["kind"]])
    })

    it("rejects an unknown key and points at it", () => {
        expect(issuePaths(thoughtFrontmatterSchema, { ...thought, tags: ["a"] })).toEqual([["tags"]])
    })

    it.each(BOOK_ONLY_KEYS)("rejects the book-only key %s on a thought", (key) => {
        expect(issuePaths(thoughtFrontmatterSchema, { ...thought, [key]: fullBook[key] })).toEqual([[key]])
    })
})

describe("bookFrontmatterSchema", () => {
    it("accepts a book with author and without the optional keys", () => {
        const result = bookFrontmatterSchema.safeParse(book)
        expect(result.success).toBe(true)
        if (result.success) expect(result.data).toEqual(book)
    })

    it("accepts every key a book may have and keeps the values as they are", () => {
        const result = bookFrontmatterSchema.safeParse(fullBook)
        expect(result.success).toBe(true)
        if (result.success) expect(result.data).toEqual(fullBook)
    })

    it.each(["isbn", "officialUrl", "readAt"] as const)("accepts a book without %s", (key) => {
        const { [key]: _omitted, ...rest } = fullBook
        expect(bookFrontmatterSchema.safeParse(rest).success).toBe(true)
    })

    it.each([...COMMON_REQUIRED_KEYS, "author"] as const)("rejects the frontmatter without %s", (key) => {
        const { [key]: _omitted, ...rest } = book
        expect(issuePaths(bookFrontmatterSchema, rest)).toEqual([[key]])
    })

    it.each<[string, Record<string, unknown>]>([
        ...COMMON_WRONG_TYPES,
        ["author", { author: 1 }],
        ["author", { author: ["著者"] }],
        ["isbn", { isbn: 9784000000000 }],
        ["officialUrl", { officialUrl: 1 }],
        ["readAt", { readAt: new Date("2025-12-31T00:00:00Z") }],
        ["readAt", { readAt: "not a date" }],
    ])("rejects a wrong type of %s", (key, override) => {
        const paths = issuePaths(bookFrontmatterSchema, { ...fullBook, ...override })
        expect(paths.length).toBeGreaterThan(0)
        for (const p of paths) expect(p[0]).toBe(key)
    })

    it("rejects kind: thought", () => {
        expect(issuePaths(bookFrontmatterSchema, { ...book, kind: "thought" })).toEqual([["kind"]])
    })

    it("rejects an unknown key and points at it", () => {
        expect(issuePaths(bookFrontmatterSchema, { ...book, tags: ["a"] })).toEqual([["tags"]])
    })
})

describe.each([
    ["thought", thoughtFrontmatterSchema, thought],
    ["book", bookFrontmatterSchema, book],
] as const)("the id of a %s", (_kind, schema, frontmatter) => {
    it.each(["a", "7", "Clean-Code", "book-12"])("accepts %j", (id) => {
        expect(schema.safeParse({ ...frontmatter, id }).success).toBe(true)
    })

    it.each(["", "日本語", "note-日本語", "ｂｏｏｋ", "a b", " a", "a/b", "a.b", "a_b", "a\n", "a\nb"])("rejects %j", (id) => {
        expect(issuePaths(schema, { ...frontmatter, id })).toEqual([["id"]])
    })
})

describe("noteFrontmatterSchema", () => {
    it("accepts a thought and a book", () => {
        expect(noteFrontmatterSchema.safeParse(thought).success).toBe(true)
        expect(noteFrontmatterSchema.safeParse(fullBook).success).toBe(true)
    })

    it("rejects a kind other than thought or book", () => {
        expect(noteFrontmatterSchema.safeParse({ ...thought, kind: "note" }).success).toBe(false)
        const { kind: _omitted, ...rest } = thought
        expect(noteFrontmatterSchema.safeParse(rest).success).toBe(false)
    })

    it("checks a thought with the thought keys and a book with the book keys", () => {
        expect(noteFrontmatterSchema.safeParse({ ...thought, author: "著者" }).success).toBe(false)
        const { author: _omitted, ...bookWithoutAuthor } = book
        expect(noteFrontmatterSchema.safeParse(bookWithoutAuthor).success).toBe(false)
    })
})

describe("the templates under docs/templates", () => {
    function template(file: string) {
        return matter(fs.readFileSync(path.join(TEMPLATES_ROOT, file), "utf-8"))
    }

    it("has the thought template that passes the thought schema", () => {
        const { data } = template("thought.template.md")
        const result = thoughtFrontmatterSchema.safeParse(data)
        expect(result.success, result.success ? "" : JSON.stringify(result.error.issues)).toBe(true)
    })

    it("has the book template that passes the book schema", () => {
        const { data } = template("book.template.md")
        const result = bookFrontmatterSchema.safeParse(data)
        expect(result.success, result.success ? "" : JSON.stringify(result.error.issues)).toBe(true)
    })

    it("keeps the headings of the former book memo template in the book template body", () => {
        const { content } = template("book.template.md")
        expect(content).toMatch(/^## 評価$/m)
        expect(content).toMatch(/^## 内容$/m)
        expect(content).toMatch(/^- 難易度:/m)
        expect(content).toMatch(/^- 読んだきっかけ:/m)
        expect(content).toMatch(/^- ターゲット:/m)
        expect(content.indexOf("## 評価")).toBeLessThan(content.indexOf("## 内容"))
    })

    it("no longer has book-memo.template.md at the repository root", () => {
        expect(fs.existsSync(path.join(REPO_ROOT, "book-memo.template.md"))).toBe(false)
    })
})
