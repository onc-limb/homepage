import fs from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    listPublishedArticles: vi.fn(),
    getProjects: vi.fn(),
    getSkills: vi.fn(),
}))

vi.mock("@/lib/articles", () => ({
    listPublishedArticles: mocks.listPublishedArticles,
}))

// the real listProjects / projectHref are kept; only the md loading is replaced
vi.mock("@/lib/portfolio", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/portfolio")>()),
    getProjects: mocks.getProjects,
}))

// vitest stubs require.context, so getSkills() is replaced; the default is no skills
vi.mock("@/lib/skills", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/skills")>()),
    getSkills: mocks.getSkills,
}))

// docs/notes has no md yet; the samples go through the real parseNoteSources
const notes = vi.hoisted(() => ({ sources: [] as NoteSource[] }))
vi.mock("@/lib/notes", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/notes")>()
    return {
        ...actual,
        getThoughtNotes: () => actual.parseNoteSources(notes.sources).filter(actual.isThoughtNote),
        getBookNotes: () => actual.parseNoteSources(notes.sources).filter(actual.isBookNote),
    }
})

import sitemap, * as sitemapModule from "@/app/sitemap"
import { FLOORS, findGroup } from "@/lib/building/floors"
import type { NoteSource } from "@/lib/notes"
import { parseSkillSources } from "@/lib/skills"
import { hasSkillDetail, skillHref } from "@/lib/skills-meta"
import { listProjects, projectHref, type Project } from "@/lib/portfolio"
import { bookSource, thoughtSource } from "./note-sources"

/** The real docs/skills md, as require.context would give them. */
function realSkillSources() {
    const root = path.resolve(__dirname, "../../docs/skills")
    return fs
        .readdirSync(root, { recursive: true, encoding: "utf-8" })
        .filter((file) => file.endsWith(".md"))
        .map((file) => ({
            key: `./${file.split(path.sep).join("/")}`,
            raw: fs.readFileSync(path.join(root, file), "utf-8"),
        }))
}

beforeEach(() => {
    vi.unstubAllEnvs()
    notes.sources = []
    mocks.getProjects.mockReset()
    mocks.listPublishedArticles.mockReset()
    mocks.getSkills.mockReset()
    mocks.getSkills.mockReturnValue([])
    mocks.getProjects.mockReturnValue([
        { id: "project-a", updatedAt: "2026-01-02T03:04:05+09:00" },
        { id: "project-b", updatedAt: "2026-02-03T04:05:06+09:00" },
    ])
    mocks.listPublishedArticles.mockResolvedValue([
        { slug: "published-a", updatedAt: "2026-03-04T05:06:07+09:00" },
        { slug: "published-b", updatedAt: "2026-04-05T06:07:08+09:00" },
    ])
})

describe("sitemap", () => {
    it("includes every public static and portfolio URL, without the blog nor its articles", async () => {
        const entries = await sitemap()
        const urls = entries.map((entry) => entry.url)

        expect(urls).toEqual([
            "https://onc-limb.com",
            "https://onc-limb.com/b1",
            "https://onc-limb.com/1f",
            "https://onc-limb.com/2f",
            "https://onc-limb.com/3f",
            "https://onc-limb.com/rf",
            "https://onc-limb.com/1f/profile",
            "https://onc-limb.com/2f/histories",
            "https://onc-limb.com/2f/skills",
            "https://onc-limb.com/b1/studies",
            "https://onc-limb.com/3f/portfolios",
            "https://onc-limb.com/1f/contact",
            // newest first, in the order of the list page
            "https://onc-limb.com/3f/portfolios/project-b",
            "https://onc-limb.com/3f/portfolios/project-a",
        ])
    })

    it("lists the five floor pages built from FLOORS", async () => {
        const entries = await sitemap()
        const paths = entries.map((entry) => new URL(entry.url).pathname)

        expect(paths).toEqual(expect.arrayContaining(FLOORS.map((floor) => floor.url)))
    })

    it("lists the contact page at its 1F URL and drops the retired /contact and /social", async () => {
        const entries = await sitemap()
        const paths = entries.map((entry) => new URL(entry.url).pathname)

        expect(paths).toContain(findGroup("contact").url)
        expect(paths).toContain("/1f/contact")
        expect(paths).not.toContain("/contact")
        expect(paths).not.toContain("/social")
    })

    it("lists the profile at its 1F URL and the histories at their 2F URL, and drops the retired /profile", async () => {
        const entries = await sitemap()
        const paths = entries.map((entry) => new URL(entry.url).pathname)

        expect(paths).toContain(findGroup("profile").url)
        expect(paths).toContain("/1f/profile")
        expect(paths).toContain(findGroup("histories").url)
        expect(paths).toContain("/2f/histories")
        expect(paths).not.toContain("/profile")
    })

    it("lists the skills at their 2F URL and the studies at their B1 URL, and drops the retired /skills", async () => {
        const entries = await sitemap()
        const paths = entries.map((entry) => new URL(entry.url).pathname)

        expect(paths).toContain(findGroup("skills").url)
        expect(paths).toContain("/2f/skills")
        expect(paths).toContain(findGroup("studies").url)
        expect(paths).toContain("/b1/studies")
        expect(paths).not.toContain("/skills")
    })

    it("uses content timestamps instead of the build time", async () => {
        const entries = await sitemap()
        const byUrl = new Map(entries.map((entry) => [entry.url, entry]))

        expect(byUrl.get("https://onc-limb.com")?.lastModified).toBeUndefined()
        expect(byUrl.get("https://onc-limb.com/3f/portfolios")?.lastModified).toEqual(
            new Date("2026-02-03T04:05:06+09:00"),
        )
        expect(byUrl.get("https://onc-limb.com/3f/portfolios/project-a")?.lastModified).toEqual(
            new Date("2026-01-02T03:04:05+09:00"),
        )
    })

    it("lists the portfolios at their 3F URL and drops the retired /portfolio URLs", async () => {
        const entries = await sitemap()
        const paths = entries.map((entry) => new URL(entry.url).pathname)

        expect(paths).toContain(findGroup("portfolios").url)
        expect(paths).toContain("/3f/portfolios")
        expect(paths.filter((pathname) => pathname === "/portfolio" || pathname.startsWith("/portfolio/"))).toEqual([])
    })

    it("lists one detail page per project, from the same list as the list page", async () => {
        const projects = mocks.getProjects() as Project[]
        const entries = await sitemap()
        const prefix = `${findGroup("portfolios").url}/`
        const detailPaths = entries
            .map((entry) => new URL(entry.url).pathname)
            .filter((pathname) => pathname.startsWith(prefix))

        expect(detailPaths).toEqual(listProjects(projects).map(projectHref))
    })

    it("drops the retired /blog page and its articles, and does not read the articles from the DB", async () => {
        // the articles mock still returns published articles; the sitemap must not list them
        const entries = await sitemap()
        const paths = entries.map((entry) => new URL(entry.url).pathname)

        expect(paths.filter((pathname) => pathname === "/blog" || pathname.startsWith("/blog/"))).toEqual([])
        expect(mocks.listPublishedArticles).not.toHaveBeenCalled()
    })

    it("is not forced to render dynamically, since it no longer reads the DB", () => {
        expect(sitemapModule).not.toHaveProperty("dynamic")
    })

    describe("notes and books", () => {
        const THOUGHTS = [
            thoughtSource({ id: "older", updatedAt: "2026-05-01T00:00:00+09:00" }),
            thoughtSource({ id: "newer", updatedAt: "2026-06-01T00:00:00+09:00" }),
        ]
        const BOOKS = [bookSource({ id: "a-book", author: "著者", updatedAt: "2026-07-01T00:00:00+09:00" })]

        it.each([
            ["only notes has published ones", THOUGHTS, ["/3f/notes", "/3f/notes/newer", "/3f/notes/older"]],
            ["only books has published ones", BOOKS, ["/3f/books", "/3f/books/a-book"]],
            [
                "both have published ones",
                [...THOUGHTS, ...BOOKS],
                ["/3f/notes", "/3f/books", "/3f/notes/newer", "/3f/notes/older", "/3f/books/a-book"],
            ],
            [
                "both have published and unpublished ones",
                [
                    ...THOUGHTS,
                    thoughtSource({ id: "draft", publish: false }),
                    ...BOOKS,
                    bookSource({ id: "draft-book", author: "著者", publish: false }),
                ],
                ["/3f/notes", "/3f/books", "/3f/notes/newer", "/3f/notes/older", "/3f/books/a-book"],
            ],
            [
                "both have only unpublished ones",
                [thoughtSource({ id: "draft", publish: false }), bookSource({ id: "draft", author: "著者", publish: false })],
                [],
            ],
        ])("adds only the list pages with papers and the detail pages of the published papers: %s", async (_, sources, added) => {
            const before = (await sitemap()).map((entry) => new URL(entry.url).pathname)
            notes.sources = sources
            const after = (await sitemap()).map((entry) => new URL(entry.url).pathname)

            expect(after.filter((pathname) => !before.includes(pathname))).toEqual(added)
            expect(after).toHaveLength(before.length + added.length)
        })

        it("uses the newest updatedAt of each list as its timestamp", async () => {
            notes.sources = [...THOUGHTS, ...BOOKS]
            const byUrl = new Map((await sitemap()).map((entry) => [entry.url, entry]))

            expect(byUrl.get("https://onc-limb.com/3f/notes")?.lastModified).toEqual(new Date("2026-06-01T00:00:00+09:00"))
            expect(byUrl.get("https://onc-limb.com/3f/books")?.lastModified).toEqual(new Date("2026-07-01T00:00:00+09:00"))
        })

        it("uses the updatedAt of each paper as the timestamp of its detail page", async () => {
            notes.sources = [...THOUGHTS, ...BOOKS]
            const byUrl = new Map((await sitemap()).map((entry) => [entry.url, entry]))

            expect(byUrl.get("https://onc-limb.com/3f/notes/older")?.lastModified).toEqual(new Date("2026-05-01T00:00:00+09:00"))
            expect(byUrl.get("https://onc-limb.com/3f/notes/newer")?.lastModified).toEqual(new Date("2026-06-01T00:00:00+09:00"))
            expect(byUrl.get("https://onc-limb.com/3f/books/a-book")?.lastModified).toEqual(new Date("2026-07-01T00:00:00+09:00"))
        })
    })

    it("drops the retired /books page", async () => {
        const entries = await sitemap()
        const paths = entries.map((entry) => new URL(entry.url).pathname)

        expect(paths).not.toContain("/books")
        expect(paths.filter((pathname) => pathname.startsWith("/books/"))).toEqual([])
    })

    it("does not list the /design token showcase", async () => {
        const entries = await sitemap()
        const paths = entries.map((entry) => new URL(entry.url).pathname)

        expect(paths.filter((path) => path === "/design" || path.startsWith("/design/"))).toEqual(
            [],
        )
    })

    it("uses NEXT_PUBLIC_SITE_URL and removes a trailing slash", async () => {
        vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://preview.example.com/")

        const entries = await sitemap()

        expect(
            entries.every(
                (entry) =>
                    entry.url === "https://preview.example.com" ||
                    entry.url.startsWith("https://preview.example.com/"),
            ),
        ).toBe(true)
        expect(entries.some((entry) => entry.url.includes(".com//"))).toBe(false)
    })

    it("lists one detail page per published skill that has a body, at its own floor's URL, after the existing URLs", async () => {
        const sources = realSkillSources()
        const published = parseSkillSources(sources)
        expect(published.length).toBeGreaterThan(0)
        const withoutSkills = (await sitemap()).map((entry) => entry.url)

        mocks.getSkills.mockReturnValue(published)
        const urls = (await sitemap()).map((entry) => entry.url)

        // the existing URLs keep their order; the skill pages are added after them
        expect(urls.slice(0, withoutSkills.length)).toEqual(withoutSkills)
        const added = urls.slice(withoutSkills.length)
        expect([...added].sort()).toEqual(
            published.filter(hasSkillDetail).map((skill) => `https://onc-limb.com${skillHref(skill)}`).sort(),
        )
        // skills with an empty body have no detail page, so the sitemap leaves them out
        expect(added.length).toBeLessThan(published.length)

        const detailPaths = urls
            .map((url) => new URL(url).pathname)
            .filter((pathname) =>
                [findGroup("skills").url, findGroup("studies").url].some((list) => pathname.startsWith(`${list}/`)),
            )
        const withBody = published.filter(hasSkillDetail).length
        expect(detailPaths).toHaveLength(withBody)
        expect(new Set(detailPaths).size).toBe(withBody)

        // no unpublished skill is listed
        const unpublished = sources
            .filter((source) => /^publish:\s*false\s*$/m.test(source.raw))
            .map((source) => source.key.replace(/^.*\//, "").replace(/\.md$/, ""))
        expect(unpublished.length).toBeGreaterThan(0)
        for (const slug of unpublished) {
            expect(detailPaths.filter((pathname) => pathname.endsWith(`/${slug}`)), slug).toEqual([])
        }
    })
})
