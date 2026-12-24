import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import matter from "gray-matter"
import { createClient, type Client } from "@libsql/client"
import { drizzle } from "drizzle-orm/libsql"
import { migrate } from "drizzle-orm/libsql/migrator"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { isBookNote, parseNoteSource, type BookNote } from "@/lib/notes"
import { bookFrontmatterSchema } from "@/lib/validations/notes"
import { describeTarget } from "@/scripts/db-target"
import { bookRowToNote, exportBooks, type BookRow } from "@/scripts/book-notes-export"

/**
 * Export of the DB books (books, tags, book_tags) to the 3F bookshelf md
 * (docs/notes/books/book-<id>.md).
 *
 * The conversion is a pure function, so its frontmatter and body are checked
 * directly and then read back through bookFrontmatterSchema and parseNoteSource.
 * The export itself runs against a temporary file: libSQL DB built from the real
 * migrations (read only) and writes into a temporary directory, so neither
 * service/local.db nor the real docs/notes/books are touched.
 */

const DRIZZLE_DIR = path.resolve(__dirname, "../../drizzle")
const REAL_BOOKS_DIR = path.resolve(__dirname, "../../docs/notes/books")

function row(overrides: Partial<BookRow> = {}): BookRow {
    return {
        id: 1,
        title: "Title",
        author: "Author",
        publisher: null,
        publishedYear: null,
        isbn: null,
        officialUrl: null,
        ogpImage: null,
        memo: null,
        isRead: false,
        createdAt: "2026-01-02 03:04:05",
        updatedAt: "2026-02-03 04:05:06",
        ...overrides,
    }
}

/** Reads a generated md the way the bookshelf does (folder books/, id must match the file name). */
function readBack(fileName: string, content: string): BookNote {
    const note = parseNoteSource({ key: `./books/${fileName}`, raw: content })
    if (!isBookNote(note)) throw new Error(`${fileName} was not read as a book`)
    return note
}

/** Splits the body into the leading HTML comment's lines and the text after the comment. */
function splitBody(body: string): { commentLines: string[]; rest: string } {
    expect(body.startsWith("<!--")).toBe(true)
    const end = body.indexOf("-->")
    expect(end).toBeGreaterThan(0)
    const commentLines = body
        .slice("<!--".length, end)
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    return { commentLines, rest: body.slice(end + "-->".length) }
}

/** Parses the `key: <json>` lines of the comment back into values. */
function commentValues(commentLines: string[]): [string, unknown][] {
    return commentLines.map((line) => {
        const separator = line.indexOf(": ")
        expect(separator).toBeGreaterThan(0)
        return [line.slice(0, separator), JSON.parse(line.slice(separator + 2))]
    })
}

describe("bookRowToNote frontmatter", () => {
    it("names the file book-<DB id>.md and writes the book frontmatter in UTC ISO 8601", () => {
        const note = bookRowToNote(
            row({
                id: 3,
                title: "Refactoring",
                author: "Martin Fowler",
                isbn: "9784274224546",
                officialUrl: "https://example.com/refactoring",
                createdAt: "2026-01-02 03:04:05",
                updatedAt: "2026-01-02 23:30:59",
            }),
            ["design", "refactoring"],
        )

        expect(note.fileName).toBe("book-3.md")
        expect(matter(note.content).data).toEqual({
            id: "book-3",
            title: "Refactoring",
            kind: "book",
            topics: ["design", "refactoring"],
            createdAt: "2026-01-02T03:04:05Z",
            updatedAt: "2026-01-02T23:30:59Z",
            publish: false,
            author: "Martin Fowler",
            isbn: "9784274224546",
            officialUrl: "https://example.com/refactoring",
        })
    })

    it("writes the keys in the order of the book template", () => {
        const note = bookRowToNote(row({ isbn: "9784000000000", officialUrl: "https://example.com/b" }), ["x"])

        expect(Object.keys(matter(note.content).data)).toEqual([
            "id",
            "title",
            "kind",
            "topics",
            "createdAt",
            "updatedAt",
            "publish",
            "author",
            "isbn",
            "officialUrl",
        ])
    })

    it("leaves out isbn and officialUrl when they have no value, never writes readAt, and passes the strict schema", () => {
        const note = bookRowToNote(row({ isbn: null, officialUrl: "" }), [])
        const data = matter(note.content).data

        expect(data).not.toHaveProperty("isbn")
        expect(data).not.toHaveProperty("officialUrl")
        expect(data).not.toHaveProperty("readAt")
        expect(data.topics).toEqual([])
        expect(bookFrontmatterSchema.safeParse(data).success).toBe(true)
    })

    it("leaves out an empty isbn too", () => {
        const data = matter(bookRowToNote(row({ isbn: "", officialUrl: null }), []).content).data

        expect(data).not.toHaveProperty("isbn")
        expect(data).not.toHaveProperty("officialUrl")
    })

    it("keeps YAML symbols in the values and reads back through bookFrontmatterSchema and parseNoteSource", () => {
        const note = bookRowToNote(
            row({ id: 1, title: "Clean Code: アジャイル # 実践", author: "- 著者", isbn: "9784798126708" }),
            ["設計: 原則", "#tag"],
        )

        expect(bookFrontmatterSchema.safeParse(matter(note.content).data).success).toBe(true)
        const parsed = readBack(note.fileName, note.content)
        expect(parsed.id).toBe("book-1")
        expect(parsed.title).toBe("Clean Code: アジャイル # 実践")
        expect(parsed.author).toBe("- 著者")
        expect(parsed.isbn).toBe("9784798126708")
        expect(typeof parsed.isbn).toBe("string")
        expect(parsed.topics).toEqual(["設計: 原則", "#tag"])
        expect(parsed.publish).toBe(false)
    })

    it("rejects a created_at that is not in the SQLite datetime form, naming the book", () => {
        expect(() => bookRowToNote(row({ id: 7, createdAt: "2026/01/02 03:04:05" }), [])).toThrow(
            /7[\s\S]*2026\/01\/02 03:04:05/,
        )
    })

    it("rejects an updated_at that is not in the SQLite datetime form, naming the book", () => {
        expect(() => bookRowToNote(row({ id: 8, updatedAt: "2026-01-02T03:04:05+09:00" }), [])).toThrow(
            /8[\s\S]*2026-01-02T03:04:05\+09:00/,
        )
    })

    it("keeps an updated_at the old studio wrote with toISOString()", () => {
        const data = matter(bookRowToNote(row({ updatedAt: "2026-03-01T12:34:56.789Z" }), []).content).data
        expect(data.updatedAt).toBe("2026-03-01T12:34:56.789Z")
        expect(bookFrontmatterSchema.safeParse(data).success).toBe(true)
    })
})

describe("bookRowToNote body", () => {
    it("is one leading HTML comment with the four DB-only values, a blank line, and the memo as is", () => {
        const memo = "## 感想\n良かった\n"
        const note = bookRowToNote(
            row({ publisher: "翔泳社", publishedYear: 2013, ogpImage: null, isRead: true, memo }),
            [],
        )
        const { body } = readBack(note.fileName, note.content)
        const { commentLines, rest } = splitBody(body)

        expect(commentLines).toEqual([
            'publisher: "翔泳社"',
            "published_year: 2013",
            "ogp_image: null",
            "is_read: true",
        ])
        expect(rest).toBe(`\n\n${memo}`)
        expect(body.match(/<!--/g)).toHaveLength(1)
    })

    it("keeps every DB-only value, null ones included, so the comment parses back to the row", () => {
        const note = bookRowToNote(
            row({ publisher: null, publishedYear: null, ogpImage: "https://example.com/ogp.png", isRead: false }),
            [],
        )
        const { commentLines } = splitBody(readBack(note.fileName, note.content).body)

        expect(commentValues(commentLines)).toEqual([
            ["publisher", null],
            ["published_year", null],
            ["ogp_image", "https://example.com/ogp.png"],
            ["is_read", false],
        ])
    })

    it("has nothing but the comment when the memo is null", () => {
        const note = bookRowToNote(row({ memo: null }), [])
        const { rest } = splitBody(readBack(note.fileName, note.content).body)

        expect(rest.trim()).toBe("")
    })

    it("does not let a value containing --> or <!-- close or open the comment", () => {
        const note = bookRowToNote(row({ publisher: "A-->B <!-- C", memo: "memo\n" }), [])
        const { body } = readBack(note.fileName, note.content)

        expect(body.match(/-->/g)).toHaveLength(1)
        expect(body.match(/<!--/g)).toHaveLength(1)
        const { commentLines, rest } = splitBody(body)
        expect(commentValues(commentLines)[0]).toEqual(["publisher", "A-->B <!-- C"])
        expect(rest).toBe("\n\nmemo\n")
    })
})

describe("exportBooks", () => {
    let workDir: string
    let outDir: string
    let url: string
    let client: Client

    beforeEach(async () => {
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), "export-books-"))
        outDir = path.join(workDir, "books")
        fs.mkdirSync(outDir)
        url = `file:${path.join(workDir, "test.db")}`
        client = createClient({ url })
        await migrate(drizzle(client), { migrationsFolder: DRIZZLE_DIR })

        await client.execute({
            sql: `INSERT INTO books (id, title, author, publisher, published_year, isbn, official_url, ogp_image, memo, is_read, created_at, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [7, "Seven", "Author A", "Pub", 2020, "9784000000007", "https://example.com/7", null, "memo seven\n", 1, "2025-03-04 05:06:07", "2025-04-05 06:07:08"],
        })
        await client.execute({
            sql: `INSERT INTO books (id, title, author, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
            args: [12, "Twelve", "Author B", "2025-05-06 07:08:09", "2025-06-07 08:09:10"],
        })
        await client.execute("INSERT INTO tags (id, name) VALUES (1, '設計'), (2, 'Alpha'), (3, 'unused')")
        await client.execute("INSERT INTO book_tags (book_id, tag_id) VALUES (7, 1), (7, 2)")
    })

    afterEach(() => {
        client.close()
        fs.rmSync(workDir, { recursive: true, force: true })
    })

    async function snapshotTables() {
        const result: Record<string, unknown[]> = {}
        for (const table of ["books", "tags", "book_tags"]) {
            result[table] = (await client.execute(`SELECT * FROM ${table} ORDER BY rowid`)).rows.map((r) => ({ ...r }))
        }
        return result
    }

    function run(targetUrl = url) {
        const lines: string[] = []
        return exportBooks({ client, url: targetUrl, outDir, log: (line: string) => lines.push(line) }).then(
            (counts) => ({ counts, lines }),
        )
    }

    it("writes one book-<DB id>.md per book whose frontmatter id matches and passes parseNoteSource", async () => {
        const { counts } = await run()

        expect(fs.readdirSync(outDir).sort()).toEqual(["book-12.md", "book-7.md"])
        expect(counts).toEqual({ written: 2, skipped: 0 })

        const seven = readBack("book-7.md", fs.readFileSync(path.join(outDir, "book-7.md"), "utf-8"))
        expect(seven).toMatchObject({
            id: "book-7",
            kind: "book",
            title: "Seven",
            author: "Author A",
            topics: ["Alpha", "設計"],
            createdAt: "2025-03-04T05:06:07Z",
            updatedAt: "2025-04-05T06:07:08Z",
            publish: false,
            isbn: "9784000000007",
            officialUrl: "https://example.com/7",
        })
        expect(commentValues(splitBody(seven.body).commentLines)).toEqual([
            ["publisher", "Pub"],
            ["published_year", 2020],
            ["ogp_image", null],
            ["is_read", true],
        ])
        expect(splitBody(seven.body).rest).toBe("\n\nmemo seven\n")

        const twelve = readBack("book-12.md", fs.readFileSync(path.join(outDir, "book-12.md"), "utf-8"))
        expect(twelve.id).toBe("book-12")
        expect(twelve.topics).toEqual([])
        expect(twelve).not.toHaveProperty("isbn")
        expect(twelve).not.toHaveProperty("officialUrl")
        expect(twelve).not.toHaveProperty("readAt")
        expect(commentValues(splitBody(twelve.body).commentLines)).toEqual([
            ["publisher", null],
            ["published_year", null],
            ["ogp_image", null],
            ["is_read", false],
        ])
    })

    it("prints the target in the describeTarget form and the written and skipped counts", async () => {
        const { lines } = await run()

        expect(lines).toContain(`接続先: ${describeTarget(url)}`)
        expect(lines).toContain("書いた: 2 件")
        expect(lines).toContain("飛ばした（既にある）: 0 件")
    })

    it("does not overwrite an existing file nor write it under another name, and counts it as skipped", async () => {
        fs.writeFileSync(path.join(outDir, "book-7.md"), "existing")

        const { counts, lines } = await run()

        expect(fs.readFileSync(path.join(outDir, "book-7.md"), "utf-8")).toBe("existing")
        expect(fs.readdirSync(outDir).sort()).toEqual(["book-12.md", "book-7.md"])
        expect(counts).toEqual({ written: 1, skipped: 1 })
        expect(lines).toContain("書いた: 1 件")
        expect(lines).toContain("飛ばした（既にある）: 1 件")
    })

    it("skips everything on a second run and leaves the first run's files as they were", async () => {
        await run()
        const before = fs.readFileSync(path.join(outDir, "book-7.md"), "utf-8")

        const { counts } = await run()

        expect(counts).toEqual({ written: 0, skipped: 2 })
        expect(fs.readFileSync(path.join(outDir, "book-7.md"), "utf-8")).toBe(before)
    })

    it("prints only the host of a remote target, not its credentials", async () => {
        const remote = "libsql://reader:s3cret-pass@books-db.example.turso.io?authToken=tok-abc123"

        const { lines } = await run(remote)
        const output = lines.join("\n")

        expect(lines).toContain(`接続先: ${describeTarget(remote)}`)
        expect(output).toContain("books-db.example.turso.io")
        expect(output).not.toContain("s3cret-pass")
        expect(output).not.toContain("tok-abc123")
        expect(output).not.toContain("reader")
    })

    it("leaves the books, tags and book_tags rows and the real docs/notes/books unchanged", async () => {
        const tablesBefore = await snapshotTables()
        const realBefore = fs.existsSync(REAL_BOOKS_DIR) ? fs.readdirSync(REAL_BOOKS_DIR).sort() : null

        await run()

        expect(await snapshotTables()).toEqual(tablesBefore)
        expect(fs.existsSync(REAL_BOOKS_DIR) ? fs.readdirSync(REAL_BOOKS_DIR).sort() : null).toEqual(realBefore)
    })
})
