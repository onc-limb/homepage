// @vitest-environment jsdom
import * as React from "react"
import type { Metadata } from "next"
import type { ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { detailPeek, expectPeekBandFirst, layoutOn } from "@/components/ds/__tests__/peek-band"
import { precedes } from "@/components/ds/__tests__/render"
import { PROSE_BODY } from "@/components/ds/prose-styles"
import { bookSource, thoughtSource } from "@/lib/__tests__/note-sources"
import { getEntries } from "@/lib/building/entries"
import { findGroup } from "@/lib/building/floors"
import type { NoteSource } from "@/lib/notes"
import { absoluteUrl } from "@/lib/seo"

/**
 * Note detail pages (/3f/notes/[id] and /3f/books/[id]) contract tests.
 *
 * Both pages have the shape of the portfolio detail: the peek band of 3F, the `$ cat ~/3f/<list>/<id>.md`
 * command, the title, a KeyValue, the md body rendered by Prose and the PagerDoors in the order of the list page.
 * The KeyValue of a book has 著者 / ISBN / 公式サイト / 読んだ日 (only the ones the md has), and both kinds have
 * 更新日 and トピック. An unpublished note, an unknown id and the id of the other kind are a 404.
 *
 * vitest stubs require.context, so the md come from the sources below through the real parseNoteSources.
 */

const notes = vi.hoisted(() => ({ sources: [] as NoteSource[] }))

vi.mock("@/lib/notes", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/notes")>()
    return {
        ...actual,
        getNotes: () => actual.parseNoteSources(notes.sources),
        getThoughtNotes: () => actual.parseNoteSources(notes.sources).filter(actual.isThoughtNote),
        getBookNotes: () => actual.parseNoteSources(notes.sources).filter(actual.isBookNote),
    }
})

vi.mock("next/link", () => ({
    default: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}))

import * as bookModule from "@/app/3f/books/[id]/page"
import * as noteModule from "@/app/3f/notes/[id]/page"

type Params = { params: Promise<{ id: string }> }
type DetailModule = {
    default: (props: Params) => ReactElement | Promise<ReactElement>
    generateStaticParams: () => Array<{ id: string }> | Promise<Array<{ id: string }>>
    generateMetadata: (props: Params) => Metadata | Promise<Metadata>
}

const NOTE_PAGE = noteModule as unknown as DetailModule
const BOOK_PAGE = bookModule as unknown as DetailModule

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404"

// what scripts/export-books-to-notes.ts writes at the top of a book's body
const EXPORT_COMMENT = '<!--\npublisher: "出版社"\npublished_year: 2013\nogp_image: null\nis_read: true\n-->'

// neither oldest first nor newest first, with an unpublished one that would be the newest;
// "shared" is the id of both a note and a book
const THOUGHTS = [
    thoughtSource({ id: "shared", title: "境界の話", topics: ["設計", "チーム"], updatedAt: "2026-02-10T00:30:00+09:00", body: "## 境界\n\nノートの本文" }),
    thoughtSource({ id: "draft", title: "下書き", updatedAt: "2026-12-01T09:00:00+09:00", publish: false }),
    thoughtSource({ id: "oldest", title: "話題のないノート", updatedAt: "2026-01-05T09:00:00+09:00" }),
    thoughtSource({ id: "newest", title: "名前の話", topics: ["命名"], updatedAt: "2026-03-15T09:00:00+09:00" }),
]
const BOOKS = [
    bookSource({
        id: "shared",
        title: "古い本",
        author: "著者 A",
        isbn: "9784000000000",
        officialUrl: "https://example.com/book",
        readAt: "2026-01-10T00:30:00+09:00",
        topics: ["設計", "歴史"],
        updatedAt: "2026-02-20T00:30:00+09:00",
        body: `${EXPORT_COMMENT}\n\n## 感想\n\n本の本文`,
    }),
    bookSource({ id: "draft-book", title: "読みかけ", author: "著者 X", updatedAt: "2026-12-01T09:00:00+09:00", publish: false }),
    bookSource({ id: "oldest-book", title: "最初の本", author: "著者 C", updatedAt: "2026-01-20T09:00:00+09:00" }),
    bookSource({ id: "newest-book", title: "新しい本", author: "著者 B", updatedAt: "2026-04-01T09:00:00+09:00" }),
]

const PAGES = [
    {
        slug: "notes",
        page: NOTE_PAGE,
        title: "境界の話",
        bodyText: "ノートの本文",
        listOrder: ["newest", "shared", "oldest"],
        missing: ["draft", "unknown", "newest-book", "newest.md"],
        unpublished: THOUGHTS[1],
    },
    {
        slug: "books",
        page: BOOK_PAGE,
        title: "古い本",
        bodyText: "本の本文",
        listOrder: ["newest-book", "shared", "oldest-book"],
        missing: ["draft-book", "unknown", "newest", "newest-book.md"],
        unpublished: BOOKS[1],
    },
] as const

const params = (id: string): Params => ({ params: Promise.resolve({ id }) })

async function renderDoc(page: DetailModule, id: string): Promise<Document> {
    return new DOMParser().parseFromString(renderToStaticMarkup(await page.default(params(id))), "text/html")
}

async function renderMain(page: DetailModule, id: string): Promise<HTMLElement> {
    const mains = (await renderDoc(page, id)).querySelectorAll("main")
    expect(mains).toHaveLength(1)
    return mains[0] as HTMLElement
}

async function thrownBy(page: DetailModule, id: string): Promise<{ digest?: unknown }> {
    try {
        renderToStaticMarkup(await page.default(params(id)))
    } catch (error) {
        return error as { digest?: unknown }
    }
    throw new Error(`${id} rendered instead of throwing`)
}

/** The element rendered by Prose (it carries exactly the shared prose body classes). */
function proseOf(main: HTMLElement): Element {
    const found = Array.from(main.querySelectorAll("*")).filter((el) => el.getAttribute("class") === PROSE_BODY)
    expect(found, "Prose body").toHaveLength(1)
    return found[0]
}

/** [key, text, or the href when the value is a link] of each row of the only KeyValue. */
function keyValuesOf(main: HTMLElement): Array<[string | null, string | null]> {
    const dls = main.querySelectorAll("dl")
    expect(dls, "one KeyValue").toHaveLength(1)
    const values = Array.from(dls[0].querySelectorAll("dd"))
    return Array.from(dls[0].querySelectorAll("dt")).map((dt, i) => {
        const link = values[i].querySelector("a")
        return [dt.textContent, link ? link.getAttribute("href") : values[i].textContent]
    })
}

const pagerOf = (main: HTMLElement): Element => {
    const nav = main.querySelector('nav[aria-label="前後のページ"]')
    expect(nav, "pager nav").not.toBeNull()
    return nav!
}

/** [visible text, href] of each door inside the pager nav, in order. */
const doors = (main: HTMLElement): Array<[string, string | null]> =>
    Array.from(pagerOf(main).querySelectorAll("a")).map((a) => [(a.textContent ?? "").trim(), a.getAttribute("href")])

beforeEach(() => {
    notes.sources = [...THOUGHTS, ...BOOKS]
})

describe.each(PAGES)("note detail page /3f/$slug/[id]", ({ slug, page, title, bodyText, listOrder, missing, unpublished }) => {
    const group = findGroup(slug)

    it("shows the peek band, the cat command and the title of its own kind as the only h1", async () => {
        const main = await renderMain(page, "shared")
        const headings = main.querySelectorAll("h1")
        expect(Array.from(headings).map((h1) => h1.textContent)).toEqual([title])
        const command = headings[0].previousElementSibling!
        expect(command.textContent).toBe(`$ cat ~/3f/${slug}/shared.md`)
        expectPeekBandFirst(main, command, detailPeek(slug, layoutOn("3f", await getEntries()), slug, title))
    })

    it("puts the KeyValue, the md body and the pager in this order after the title", async () => {
        const main = await renderMain(page, "shared")
        const prose = proseOf(main)
        expect(prose.textContent).toContain(bodyText)
        const inOrder = [main.querySelector("h1")!, main.querySelector("dl")!, prose, pagerOf(main)]
        inOrder.slice(1).forEach((el, i) => expect(precedes(inOrder[i], el), `${i} before ${i + 1}`).toBe(true))
    })

    it.each(missing)("is not found for %s, and exports no metadata for it", async (id) => {
        expect((await thrownBy(page, id)).digest).toBe(NOT_FOUND_DIGEST)
        expect((await page.generateMetadata(params(id))).title).toBeUndefined()
    })

    it("shows the doors to the neighbours in the order of the list page, without a door at the ends", async () => {
        const [first, , last] = listOrder
        const titleOf = async (id: string) => (await renderMain(page, id)).querySelector("h1")!.textContent
        const back = [`${group.name}の一覧へ戻る`, group.url]

        expect(doors(await renderMain(page, first))).toEqual([back, [`次: ${title} →`, `/3f/${slug}/shared`]])
        expect(doors(await renderMain(page, "shared"))).toEqual([
            [`← 前: ${await titleOf(first)}`, `/3f/${slug}/${first}`],
            back,
            [`次: ${await titleOf(last)} →`, `/3f/${slug}/${last}`],
        ])
        expect(doors(await renderMain(page, last))).toEqual([[`← 前: ${title}`, `/3f/${slug}/shared`], back])
    })

    it("generates one page per published id of its own kind, and none while there is no published one", async () => {
        expect((await page.generateStaticParams()).map(({ id }) => id)).toEqual(listOrder)
        notes.sources = [unpublished]
        expect(await page.generateStaticParams()).toEqual([])
        notes.sources = []
        expect(await page.generateStaticParams()).toEqual([])
    })

    it("exports the title, a description without the body, the canonical URL and the shared image", async () => {
        const metadata = await page.generateMetadata(params("shared"))
        expect(metadata.title).toBe(title)
        expect(String(metadata.alternates?.canonical)).toBe(absoluteUrl(`/3f/${slug}/shared`))
        expect(metadata.description).toContain(title)
        for (const fromBody of ["<!--", "publisher", "#", bodyText]) {
            expect(metadata.description, fromBody).not.toContain(fromBody)
        }
        expect(metadata.openGraph?.images).toEqual([expect.objectContaining({ url: "/og-default.png" })])
    })

    it("has the BreadcrumbList as its only JSON-LD", async () => {
        const doc = await renderDoc(page, "shared")
        const data = Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).flatMap((script) =>
            JSON.parse(script.textContent ?? "null"),
        )
        expect(data.map((item) => item["@type"])).toEqual(["BreadcrumbList"])
        expect(data[0].itemListElement.map((item: Record<string, unknown>) => [item.name, item.item])).toEqual([
            ["Home", absoluteUrl("/")],
            [group.name, absoluteUrl(group.url)],
            [title, absoluteUrl(`/3f/${slug}/shared`)],
        ])
    })
})

describe("note detail KeyValue", () => {
    it("shows the updated date and the topics of a note", async () => {
        expect(keyValuesOf(await renderMain(NOTE_PAGE, "shared"))).toEqual([
            ["更新日", "2026-02-10"],
            ["トピック", "設計 · チーム"],
        ])
    })

    it("shows every item of a book, with the dates as written in the md", async () => {
        expect(keyValuesOf(await renderMain(BOOK_PAGE, "shared"))).toEqual([
            ["著者", "著者 A"],
            ["ISBN", "9784000000000"],
            ["公式サイト", "https://example.com/book"],
            ["読んだ日", "2026-01-10"],
            ["更新日", "2026-02-20"],
            ["トピック", "設計 · 歴史"],
        ])
    })

    it.each([
        ["missing", {}],
        ["empty", { isbn: "", officialUrl: "" }],
    ])("has no row for the items that are %s", async (_, optional) => {
        notes.sources = [bookSource({ id: "bare", author: "", updatedAt: "2026-05-01T09:00:00+09:00", ...optional })]
        expect(keyValuesOf(await renderMain(BOOK_PAGE, "bare"))).toEqual([["更新日", "2026-05-01"]])
    })

    it("links to an http official site too", async () => {
        notes.sources = [bookSource({ id: "a", author: "著者", officialUrl: "http://example.com/" })]
        expect(keyValuesOf(await renderMain(BOOK_PAGE, "a"))).toContainEqual(["公式サイト", "http://example.com/"])
    })

    it.each(["javascript:alert(1)", "//example.com/book", "ftp://example.com/book", "example.com", "/3f/books", "https://"])(
        "does not show %s as the official site",
        async (officialUrl) => {
            notes.sources = [bookSource({ id: "a", author: "著者", officialUrl })]
            const rows = keyValuesOf(await renderMain(BOOK_PAGE, "a"))
            expect(rows.map(([key]) => key)).toEqual(["著者", "更新日"])
            expect(rows.map(([, value]) => value)).not.toContain(officialUrl)
        },
    )
})

describe("body of an exported book", () => {
    it("does not show the comment at the top of the md", async () => {
        const text = (await renderMain(BOOK_PAGE, "shared")).textContent ?? ""
        for (const hidden of ["<!--", "-->", "publisher", "出版社", "is_read"]) {
            expect(text, hidden).not.toContain(hidden)
        }
    })

    it("renders the page of a book whose body is only the comment", async () => {
        notes.sources = [bookSource({ id: "only-comment", title: "メモのない本", author: "著者", body: EXPORT_COMMENT })]
        const main = await renderMain(BOOK_PAGE, "only-comment")
        expect(main.querySelector("h1")?.textContent).toBe("メモのない本")
        expect(proseOf(main).textContent?.trim()).toBe("")
    })
})
