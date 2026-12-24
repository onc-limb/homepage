// @vitest-environment jsdom
import * as React from "react"
import type { Metadata } from "next"
import type { ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { expectPeekBandFirst, groupPeek, layoutOn } from "@/components/ds/__tests__/peek-band"
import { withoutPeekBands } from "@/components/ds/__tests__/render"
import { bookSource, thoughtSource } from "@/lib/__tests__/note-sources"
import { getEntries } from "@/lib/building/entries"
import { findGroup } from "@/lib/building/floors"
import type { NoteSource } from "@/lib/notes"
import { absoluteUrl } from "@/lib/seo"

/**
 * Note list pages (/3f/notes and /3f/books) contract tests.
 *
 * Both pages have the shape of the portfolio list: the peek band of 3F, the command and the name of the
 * group from FLOORS, then a LogList with the published notes only, newest first. Each row shows the date
 * (YYYY-MM-DD), the title and the topics (a book shows its author too) and links to the detail URL.
 * While a list has no published note, its page is a 404, whatever the other list has.
 *
 * vitest stubs require.context, so the md come from the sources below through the real parseNoteSources.
 */

const notes = vi.hoisted(() => ({ sources: [] as NoteSource[] }))

vi.mock("@/lib/notes", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/notes")>()
    return {
        ...actual,
        getThoughtNotes: () => actual.parseNoteSources(notes.sources).filter(actual.isThoughtNote),
        getBookNotes: () => actual.parseNoteSources(notes.sources).filter(actual.isBookNote),
    }
})

vi.mock("next/link", () => ({
    default: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}))

import BooksPage, * as booksModule from "@/app/3f/books/page"
import NotesPage, * as notesModule from "@/app/3f/notes/page"

type RenderPage = () => ReactElement | Promise<ReactElement>

const PAGES = [
    { slug: "notes", page: NotesPage as RenderPage, metadata: (notesModule as { metadata?: Metadata }).metadata },
    { slug: "books", page: BooksPage as RenderPage, metadata: (booksModule as { metadata?: Metadata }).metadata },
] as const

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404"

// neither oldest first nor newest first, with an unpublished one that would be the newest
const THOUGHTS = [
    thoughtSource({ id: "middle", title: "境界の話", topics: ["設計", "チーム"], updatedAt: "2026-02-10T09:00:00+09:00" }),
    thoughtSource({ id: "draft", title: "下書き", topics: ["秘密"], updatedAt: "2026-12-01T09:00:00+09:00", publish: false }),
    thoughtSource({ id: "oldest", title: "話題のないノート", updatedAt: "2026-01-05T09:00:00+09:00" }),
    thoughtSource({ id: "newest", title: "名前の話", topics: ["命名"], updatedAt: "2026-03-15T09:00:00+09:00" }),
]
const BOOKS = [
    bookSource({ id: "old-book", title: "古い本", author: "著者 A", topics: ["設計", "歴史"], updatedAt: "2026-01-20T09:00:00+09:00" }),
    bookSource({ id: "draft-book", title: "読みかけ", author: "著者 X", updatedAt: "2026-12-01T09:00:00+09:00", publish: false }),
    bookSource({ id: "new-book", title: "新しい本", author: "著者 B", updatedAt: "2026-04-01T09:00:00+09:00" }),
]

async function renderMain(page: RenderPage): Promise<HTMLElement> {
    const doc = new DOMParser().parseFromString(renderToStaticMarkup(await page()), "text/html")
    const mains = doc.querySelectorAll("main")
    expect(mains).toHaveLength(1)
    return mains[0] as HTMLElement
}

async function thrownBy(page: RenderPage): Promise<{ digest?: unknown }> {
    try {
        renderToStaticMarkup(await page())
    } catch (error) {
        return error as { digest?: unknown }
    }
    throw new Error("the page rendered instead of throwing")
}

/** [href, whole text] of each row; LogList writes the date, the id, the title and the description in order. */
const rowsOf = (main: HTMLElement): Array<[string | null, string | null]> =>
    Array.from(main.querySelectorAll("ul > li")).map((row) => {
        const links = row.querySelectorAll("a")
        expect(links, row.textContent ?? "").toHaveLength(1)
        return [links[0].getAttribute("href"), links[0].textContent]
    })

const outlineOf = (main: HTMLElement): string[] =>
    [main, ...Array.from(main.querySelectorAll("*"))].map((el) => `${el.tagName}.${el.className}`)

beforeEach(() => {
    notes.sources = [...THOUGHTS, ...BOOKS]
})

describe.each(PAGES)("note list page /3f/$slug", ({ slug, page, metadata }) => {
    const group = findGroup(slug)

    it("shows the peek band of 3F, the command from FLOORS and the group name as the only h1", async () => {
        const main = await renderMain(page)
        const headings = main.querySelectorAll("h1")
        expect(Array.from(headings).map((h1) => h1.textContent)).toEqual([group.name])
        const command = headings[0].previousElementSibling!
        expect(command.textContent).toBe(`$ ${group.command}`)
        expectPeekBandFirst(main, command, groupPeek(slug, layoutOn("3f", await getEntries())))
    })

    it("is not found while its list has no published note, even when the other list has some", async () => {
        const [own, others] = slug === "notes" ? [THOUGHTS, BOOKS] : [BOOKS, THOUGHTS]
        const unpublished = own.filter((source) => source.raw.includes("publish: false"))
        expect(unpublished).toHaveLength(1)

        notes.sources = [...unpublished, ...others]
        expect((await thrownBy(page)).digest).toBe(NOT_FOUND_DIGEST)
        notes.sources = []
        expect((await thrownBy(page)).digest).toBe(NOT_FOUND_DIGEST)
    })

    it("exports the group name as title, a description and the canonical URL", () => {
        expect(metadata?.title).toBe(group.name)
        expect(metadata?.description).toEqual(expect.stringMatching(/\S/))
        expect(String(metadata?.alternates?.canonical)).toBe(absoluteUrl(group.url))
    })
})

describe("note list rows", () => {
    it("lists the published notes newest first with the date, the title and the topics", async () => {
        expect(rowsOf(await renderMain(NotesPage as RenderPage))).toEqual([
            ["/3f/notes/newest", "2026-03-15newest名前の話命名"],
            ["/3f/notes/middle", "2026-02-10middle境界の話設計 · チーム"],
            ["/3f/notes/oldest", "2026-01-05oldest話題のないノート"],
        ])
    })

    it("lists the published books newest first with the author too", async () => {
        expect(rowsOf(await renderMain(BooksPage as RenderPage))).toEqual([
            ["/3f/books/new-book", "2026-04-01new-book新しい本著者 B"],
            ["/3f/books/old-book", "2026-01-20old-book古い本著者 A · 設計 · 歴史"],
        ])
    })

    it("starts the description with the topics when a book has no author", async () => {
        notes.sources = [bookSource({ id: "no-author", title: "著者のない本", author: "", topics: ["設計", "歴史"], updatedAt: "2026-05-01T09:00:00+09:00" })]
        expect(rowsOf(await renderMain(BooksPage as RenderPage))).toEqual([
            ["/3f/books/no-author", "2026-05-01no-author著者のない本設計 · 歴史"],
        ])
    })

    it("draws both lists in the same way", async () => {
        notes.sources = [
            thoughtSource({ id: "a", topics: ["設計"] }),
            bookSource({ id: "b", author: "著者", topics: ["設計"] }),
        ]
        const [notesOutline, booksOutline] = await Promise.all(
            PAGES.map(async ({ page }) => outlineOf(withoutPeekBands(await renderMain(page)))),
        )
        expect(booksOutline).toEqual(notesOutline)
    })
})
