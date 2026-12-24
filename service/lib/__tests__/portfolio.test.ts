import fs from "node:fs"
import path from "node:path"
import { describe, it, expect } from "vitest"
import { ZodError } from "zod"

import { findGroup, toVirtualPath } from "@/lib/building/floors"
import * as portfolio from "@/lib/portfolio"
import {
    getProjects,
    listProjects,
    parsePortfolioMarkdown,
    PortfolioFrontmatterError,
    projectDate,
    projectHref,
    projectVirtualPath,
    resolveProjectPage,
    type Project,
} from "@/lib/portfolio"

/**
 * lib/portfolio contract tests.
 *
 * The list page, the detail pages (static params and pager doors) and the
 * sitemap all take their set and order from listProjects(): newest updatedAt
 * first, keeping the md order for equal timestamps. resolveProjectPage() finds
 * the project of a detail URL and its neighbours in that order. The md body is
 * kept whole (no section parsing) so the page can render it as is.
 */

const DOCS_ROOT = path.resolve(__dirname, "../../docs/portfolio")

function project(id: string, updatedAt: string): Project {
    return {
        id,
        updatedAt,
        title: `title ${id}`,
        description: `description ${id}`,
        technologies: [],
        role: "role",
        period: "period",
        highlights: [],
        body: "",
    }
}

/** Input order is neither the date order nor the id order; b and d share a timestamp. */
const PROJECTS = [
    project("c-old", "2025-01-01T00:00:00+09:00"),
    project("b-tie", "2026-07-14T19:55:38+09:00"),
    project("a-new", "2026-09-01T00:00:00+09:00"),
    project("d-tie", "2026-07-14T19:55:38+09:00"),
]

describe("getProjects()", () => {
    it("has a valid updatedAt timestamp for every project", () => {
        for (const project of getProjects()) {
            expect(Number.isFinite(Date.parse(project.updatedAt))).toBe(true)
        }
    })

    it("loads every md under docs/portfolio, each with its own id", () => {
        const files = fs.readdirSync(DOCS_ROOT).filter((file) => file.endsWith(".md"))
        const ids = getProjects().map((project) => project.id)
        expect(ids).toHaveLength(files.length)
        expect([...ids].sort()).toEqual(files.map((file) => file.replace(/\.md$/, "")).sort())
    })

    it("keeps the md body after the frontmatter as is", () => {
        for (const project of getProjects()) {
            const raw = fs.readFileSync(path.join(DOCS_ROOT, `${project.id}.md`), "utf-8")
            const afterFrontmatter = raw.replace(/^---\n[\s\S]*?\n---\n/, "")
            expect(project.body.trim(), project.id).toBe(afterFrontmatter.trim())
            // the frontmatter is not part of the body
            expect(project.body, project.id).not.toMatch(/^title:/m)
            expect(project.body, project.id).not.toMatch(/^highlights:/m)
        }
    })

    it("no longer parses the body into sections", () => {
        for (const project of getProjects()) {
            expect(project, project.id).not.toHaveProperty("detail")
        }
    })
})

const VALID_FRONTMATTER = [
    "id: sample",
    'updatedAt: "2026-01-01T00:00:00+09:00"',
    "title: サンプル",
    "description: 説明",
    "longDescription: 長い説明",
    "technologies:",
    "    - TypeScript",
    "role: 設計・開発",
    "period: 2026年〜",
    "highlights:",
    "    - ひとつ目",
    "category: personal",
    "links:",
    "    github: https://example.com/repo",
]

function md(frontmatter: string[], body = "## 概要\n\n本文。\n"): string {
    return `---\n${frontmatter.join("\n")}\n---\n${body}`
}

/** Throws what parsePortfolioMarkdown throws, so the test can look at the error itself. */
function parseError(file: string, raw: string): unknown {
    try {
        parsePortfolioMarkdown(file, raw)
    } catch (error) {
        return error
    }
    throw new Error("parsePortfolioMarkdown did not throw")
}

describe("parsePortfolioMarkdown()", () => {
    it("turns a valid md into the project with its body", () => {
        const project = parsePortfolioMarkdown("sample.md", md(VALID_FRONTMATTER))
        expect(project).toEqual({
            id: "sample",
            updatedAt: "2026-01-01T00:00:00+09:00",
            title: "サンプル",
            description: "説明",
            longDescription: "長い説明",
            technologies: ["TypeScript"],
            role: "設計・開発",
            period: "2026年〜",
            highlights: ["ひとつ目"],
            links: { github: "https://example.com/repo" },
            image: undefined,
            body: "## 概要\n\n本文。\n",
        })
        // category is allowed in the md but is not part of the project
        expect(project).not.toHaveProperty("category")
    })

    it.each([
        ["an unknown top-level key", [...VALID_FRONTMATTER, "tags:", "    - a"]],
        ["an unknown key inside links", [...VALID_FRONTMATTER, "    twitter: https://example.com"]],
        ["a wrong type", VALID_FRONTMATTER.map((line) => (line === "title: サンプル" ? "title: 1" : line))],
        ["a string instead of a list", [...VALID_FRONTMATTER.filter((l) => !/^technologies:|^    - TypeScript/.test(l)), "technologies: TypeScript"]],
        ["a missing technologies", VALID_FRONTMATTER.filter((l) => !/^technologies:|^    - TypeScript/.test(l))],
        ["a missing highlights", VALID_FRONTMATTER.filter((l) => !/^highlights:|^    - ひとつ目/.test(l))],
        ["a missing id", VALID_FRONTMATTER.filter((l) => !l.startsWith("id:"))],
    ])("throws PortfolioFrontmatterError for %s", (_label, frontmatter) => {
        expect(() => parsePortfolioMarkdown("broken.md", md(frontmatter))).toThrow(PortfolioFrontmatterError)
    })

    it("names the md and keeps the zod error as the cause", () => {
        const error = parseError("broken.md", md([...VALID_FRONTMATTER, "tags:", "    - a"]))
        expect(error).toBeInstanceOf(PortfolioFrontmatterError)
        expect(error).toBeInstanceOf(Error)
        const frontmatterError = error as PortfolioFrontmatterError
        expect(frontmatterError.name).toBe("PortfolioFrontmatterError")
        expect(frontmatterError.file).toBe("broken.md")
        expect(frontmatterError.message).toContain("broken.md")
        expect(frontmatterError.cause).toBeInstanceOf(ZodError)
        const issues = (frontmatterError.cause as ZodError).issues
        expect(issues).toHaveLength(1)
        expect(issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["tags"], path: [] })
    })

    it("does not check key: value lines in the body", () => {
        const project = parsePortfolioMarkdown("sample.md", md(VALID_FRONTMATTER, "tags: a\n\ngithub: b\n"))
        expect(project.body).toBe("tags: a\n\ngithub: b\n")
    })
})

describe("getProjects() with the real md", () => {
    it("parses all 5 md without a frontmatter error", () => {
        expect(() => getProjects()).not.toThrow()
        expect(getProjects()).toHaveLength(5)
    })
})

describe("listProjects()", () => {
    it("orders the projects newest first and keeps the input order for equal timestamps", () => {
        expect(listProjects(PROJECTS).map((p) => p.id)).toEqual(["a-new", "b-tie", "d-tie", "c-old"])
    })

    it("does not reorder its input", () => {
        const input = [...PROJECTS]
        listProjects(input)
        expect(input.map((p) => p.id)).toEqual(PROJECTS.map((p) => p.id))
    })

    it("with the real md, lists every project once", () => {
        const projects = getProjects()
        const listed = listProjects(projects)
        expect(listed).toHaveLength(projects.length)
        expect(new Set(listed.map((p) => p.id)).size).toBe(projects.length)
        const dates = listed.map((p) => Date.parse(p.updatedAt))
        expect(dates).toEqual([...dates].sort((a, b) => b - a))
    })
})

describe("project URL, virtual path and date", () => {
    it("puts the detail page under the portfolios group URL", () => {
        expect(projectHref(project("climbinsight", "2026-01-01"))).toBe(`${findGroup("portfolios").url}/climbinsight`)
        expect(projectHref(project("climbinsight", "2026-01-01"))).toBe("/3f/portfolios/climbinsight")
    })

    it("names the md under the virtual path of the group", () => {
        expect(projectVirtualPath(project("climbinsight", "2026-01-01"))).toBe(
            `${toVirtualPath(findGroup("portfolios").url)}/climbinsight.md`,
        )
        expect(projectVirtualPath(project("climbinsight", "2026-01-01"))).toBe("~/3f/portfolios/climbinsight.md")
    })

    it("shows the date of updatedAt as YYYY-MM-DD", () => {
        expect(projectDate(project("x", "2026-07-14T19:55:38+09:00"))).toBe("2026-07-14")
        for (const p of getProjects()) {
            expect(projectDate(p), p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        }
    })
})

describe("resolveProjectPage()", () => {
    it("finds a project with its neighbours in list order", () => {
        const resolved = resolveProjectPage(PROJECTS, "b-tie")
        expect(resolved.kind).toBe("found")
        if (resolved.kind !== "found") return
        expect(resolved.project.id).toBe("b-tie")
        expect(resolved.prev?.id).toBe("a-new")
        expect(resolved.next?.id).toBe("d-tie")
    })

    it("has no previous project for the first and no next project for the last", () => {
        const first = resolveProjectPage(PROJECTS, "a-new")
        const last = resolveProjectPage(PROJECTS, "c-old")
        expect(first.kind === "found" && first.prev).toBeUndefined()
        expect(first.kind === "found" && first.next?.id).toBe("b-tie")
        expect(last.kind === "found" && last.prev?.id).toBe("d-tie")
        expect(last.kind === "found" && last.next).toBeUndefined()
    })

    it.each(["unknown", "", "A-NEW", "title a-new"])("is missing for %j", (id) => {
        expect(resolveProjectPage(PROJECTS, id)).toEqual({ kind: "missing" })
    })
})

describe("removed helpers", () => {
    it.each(["getProjectById", "getProjectIds", "findAdjacentProjectIds", "formatProjectNumber"])(
        "no longer exports %s",
        (name) => {
            expect(name in portfolio).toBe(false)
        },
    )
})
