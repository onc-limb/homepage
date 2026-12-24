import { describe, expect, it, vi } from "vitest"

import { getEntries } from "@/lib/building/entries"
import { runSearches, type SearchResult } from "@/lib/building/searches"

/**
 * The guide's word searches on the real data in service/docs.
 *
 * The named papers must be hit by the word sets of 「AI に関わるもの」 and 「設計に関わるもの」.
 * The counts are not fixed here, so that editing the content does not break the test.
 *
 * As in entries.test.ts, vitest stubs require.context and getSkills() returns [], so getSkills is replaced
 * by a function that passes the real markdown of docs/skills to parseSkillSources.
 *
 * Reference: order.md AC-3
 */

vi.mock("@/lib/skills", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/skills")>()
    const nodeFs = await import("node:fs")
    const nodePath = await import("node:path")
    const root = nodePath.resolve(__dirname, "../../../docs/skills")
    const sources = nodeFs
        .readdirSync(root, { recursive: true, encoding: "utf-8" })
        .filter((file) => file.endsWith(".md"))
        .map((file) => ({
            key: `./${file.split(nodePath.sep).join("/")}`,
            raw: nodeFs.readFileSync(nodePath.join(root, file), "utf-8"),
        }))
    return { ...actual, getSkills: () => actual.parseSkillSources(sources) }
})

const AI = "grep -rliE 'ai|llm|ml|mlops|openai' ~"
const ARCHITECTURE = "grep -rliE 'architecture|アーキテクチャ|設計' ~"

const resultOf = (results: SearchResult[], command: string): SearchResult => {
    const found = results.find((result) => result.command === command)
    expect(found, command).toBeDefined()
    return found!
}

describe("word searches on the real data", () => {
    it("「AI に関わるもの」 hits the MLOps history", async () => {
        const ai = resultOf(runSearches(await getEntries()), AI)
        expect(ai.paths).toContain("~/2f/histories/04-MLOps（推薦系）.md")
    })

    it("「AI に関わるもの」 hits every portfolio tagged OpenAI API or LLM", async () => {
        const entries = await getEntries()
        const tagged = entries.filter(
            (entry) => entry.floor === "3f" && entry.tags.some((tag) => tag === "OpenAI API" || tag === "LLM")
        )
        const ai = resultOf(runSearches(entries), AI)

        expect(tagged.length).toBeGreaterThan(0)
        for (const entry of tagged) expect(ai.paths, entry.path).toContain(entry.path)
    })

    it("「設計に関わるもの」 hits the architecture interest and the Web history", async () => {
        const architecture = resultOf(runSearches(await getEntries()), ARCHITECTURE)
        expect(architecture.paths).toContain("~/1f/profile/interests/02-アーキテクチャ.md")
        expect(architecture.paths).toContain("~/2f/histories/03-Web開発（人材系）.md")
    })
})
