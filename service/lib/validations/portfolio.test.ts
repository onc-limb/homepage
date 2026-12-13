import fs from "node:fs"
import path from "node:path"
import matter from "gray-matter"
import { describe, expect, it } from "vitest"
import { portfolioFrontmatterSchema, portfolioLinksSchema } from "./portfolio"

/**
 * portfolioFrontmatterSchema contract tests.
 *
 * The frontmatter of service/docs/portfolio/*.md is checked strictly: an
 * unknown key (also inside links), a value of the wrong type or a missing
 * required key fails. Keys the page does not show (longDescription,
 * category, image, links) are written in the schema and allowed. Nothing is
 * coerced or filled in.
 */

const DOCS_ROOT = path.resolve(__dirname, "../../docs/portfolio")

const REQUIRED_KEYS = [
    "id",
    "updatedAt",
    "title",
    "description",
    "technologies",
    "role",
    "period",
    "highlights",
] as const

/** Only the required keys. */
const minimal = {
    id: "sample",
    updatedAt: "2026-01-01T00:00:00+09:00",
    title: "サンプル",
    description: "説明",
    technologies: ["TypeScript"],
    role: "設計・開発",
    period: "2026年〜",
    highlights: ["ひとつ目"],
}

/** Every key the schema knows. */
const full = {
    ...minimal,
    longDescription: "長い説明",
    links: { github: "https://example.com/repo", demo: "https://example.com", article: "https://example.com/a" },
    image: "/images/sample.png",
    category: "personal",
}

/**
 * Where each issue points. zod reports an unknown key on its parent object
 * (path) with the key names in keys, so the key is appended to the path.
 */
function issuePaths(input: unknown) {
    const result = portfolioFrontmatterSchema.safeParse(input)
    expect(result.success).toBe(false)
    if (result.success) return []
    return result.error.issues.flatMap((issue) =>
        issue.code === "unrecognized_keys" ? issue.keys.map((key) => [...issue.path, key]) : [issue.path],
    )
}

describe("portfolioFrontmatterSchema", () => {
    it("accepts the required keys only", () => {
        expect(portfolioFrontmatterSchema.safeParse(minimal).success).toBe(true)
    })

    it("accepts every optional key the page does not show", () => {
        const result = portfolioFrontmatterSchema.safeParse(full)
        expect(result.success).toBe(true)
        if (result.success) expect(result.data).toEqual(full)
    })

    it.each(["longDescription", "links", "image", "category"])("accepts the frontmatter without %s", (key) => {
        const { [key as keyof typeof full]: _omitted, ...rest } = full
        expect(portfolioFrontmatterSchema.safeParse(rest).success).toBe(true)
    })

    it("rejects an unknown top-level key and points at it", () => {
        expect(issuePaths({ ...minimal, tags: ["a"] })).toEqual([["tags"]])
    })

    it("rejects an unknown key inside links and points at it", () => {
        expect(
            issuePaths({ ...minimal, links: { github: "https://example.com", twitter: "https://example.com" } }),
        ).toEqual([["links", "twitter"]])
    })

    it("allows github inside links but rejects it at the top level", () => {
        expect(portfolioFrontmatterSchema.safeParse({ ...minimal, links: { github: "https://example.com" } }).success).toBe(
            true,
        )
        expect(issuePaths({ ...minimal, github: "https://example.com" })).toEqual([["github"]])
    })

    it.each([
        ["technologies", { technologies: "Next.js" }],
        ["technologies", { technologies: [1] }],
        ["highlights", { highlights: "ひとつ" }],
        ["title", { title: 1 }],
        ["id", { id: 1 }],
        ["updatedAt", { updatedAt: new Date("2026-01-01T00:00:00Z") }],
        ["updatedAt", { updatedAt: "not a date" }],
        ["links", { links: "x" }],
        ["links", { links: { github: 1 } }],
        ["category", { category: 1 }],
        ["longDescription", { longDescription: ["a"] }],
    ])("rejects a wrong type of %s", (key, override) => {
        const paths = issuePaths({ ...minimal, ...override })
        expect(paths.length).toBeGreaterThan(0)
        for (const p of paths) expect(p[0]).toBe(key)
    })

    it.each(REQUIRED_KEYS)("rejects the frontmatter without %s", (key) => {
        const { [key]: _omitted, ...rest } = minimal
        expect(issuePaths(rest)).toEqual([[key]])
    })

    it("does not coerce or fill in values", () => {
        const result = portfolioFrontmatterSchema.safeParse(minimal)
        expect(result.success).toBe(true)
        if (result.success) expect(result.data).toEqual(minimal)
    })
})

describe("portfolioLinksSchema", () => {
    it("accepts github, demo and article", () => {
        expect(portfolioLinksSchema.safeParse(full.links).success).toBe(true)
        expect(portfolioLinksSchema.safeParse({}).success).toBe(true)
    })

    it("rejects any other key", () => {
        expect(portfolioLinksSchema.safeParse({ github: "https://example.com", x: "y" }).success).toBe(false)
    })
})

describe("the real md under docs/portfolio", () => {
    const files = fs.readdirSync(DOCS_ROOT).filter((file) => file.endsWith(".md"))

    it("has the 5 portfolio md", () => {
        expect(files).toHaveLength(5)
    })

    it.each(files)("%s passes the schema", (file) => {
        const { data } = matter(fs.readFileSync(path.join(DOCS_ROOT, file), "utf-8"))
        const result = portfolioFrontmatterSchema.safeParse(data)
        expect(result.success, result.success ? "" : JSON.stringify(result.error.issues)).toBe(true)
    })
})
