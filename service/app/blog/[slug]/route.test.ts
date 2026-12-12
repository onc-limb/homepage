import fs from "node:fs"
import path from "node:path"
import { createClient } from "@libsql/client"
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql"
import { beforeEach, describe, expect, it, vi } from "vitest"

import * as schema from "@/lib/db/schema"

/**
 * /blog/<slug> Route Handler contract tests.
 *
 * The blog pages were retired in favour of Zenn. Old article URLs answer with a
 * permanent redirect (308) to the article's canonicalUrl when the article is
 * published and has one; otherwise they answer 404.
 *
 * The shared drizzle instance is replaced with an in-memory libSQL database whose
 * tables are built from the real migrations (read only), so the real
 * getPublishedArticleBySlug runs and a draft is told apart from a missing slug.
 */

const mocks = vi.hoisted(() => ({
    db: null as unknown as LibSQLDatabase<typeof schema>,
}))

vi.mock("@/lib/db", () => ({
    get db() {
        return mocks.db
    },
}))

import { GET } from "./route"

const DRIZZLE_DIR = path.resolve(__dirname, "../../../drizzle")

/** The migration statements in the order of drizzle/meta/_journal.json. */
function migrationStatements(): string[] {
    const journal = JSON.parse(fs.readFileSync(path.join(DRIZZLE_DIR, "meta/_journal.json"), "utf-8")) as {
        entries: { idx: number; tag: string }[]
    }
    return [...journal.entries]
        .sort((a, b) => a.idx - b.idx)
        .flatMap((entry) =>
            fs
                .readFileSync(path.join(DRIZZLE_DIR, `${entry.tag}.sql`), "utf-8")
                .split("--> statement-breakpoint")
                .map((statement) => statement.trim())
                .filter((statement) => statement.length > 0),
        )
}

function insertArticle(values: { slug: string; status: "draft" | "published"; canonicalUrl: string | null }) {
    return mocks.db.insert(schema.articles).values({ title: "T", body: "B", ...values })
}

function requestSlug(slug: string) {
    return GET(new Request(`https://onc-limb.com/blog/${slug}`), { params: Promise.resolve({ slug }) })
}

beforeEach(async () => {
    const client = createClient({ url: ":memory:" })
    for (const statement of migrationStatements()) {
        await client.execute(statement)
    }
    mocks.db = drizzle(client, { schema })
})

describe("GET /blog/[slug]", () => {
    it("redirects a published article permanently (308) to its canonicalUrl", async () => {
        await insertArticle({
            slug: "zenn-post",
            status: "published",
            canonicalUrl: "https://zenn.dev/onclimb/articles/zenn-post",
        })

        const response = await requestSlug("zenn-post")

        expect(response.status).toBe(308)
        expect(response.headers.get("location")).toBe("https://zenn.dev/onclimb/articles/zenn-post")
    })

    it("answers 404 for a draft article, even when it has a canonicalUrl", async () => {
        await insertArticle({
            slug: "draft-post",
            status: "draft",
            canonicalUrl: "https://zenn.dev/onclimb/articles/draft-post",
        })

        const response = await requestSlug("draft-post")

        expect(response.status).toBe(404)
        expect(response.headers.get("location")).toBeNull()
    })

    it("answers 404 for a slug that does not exist", async () => {
        await insertArticle({
            slug: "zenn-post",
            status: "published",
            canonicalUrl: "https://zenn.dev/onclimb/articles/zenn-post",
        })

        const response = await requestSlug("missing-post")

        expect(response.status).toBe(404)
        expect(response.headers.get("location")).toBeNull()
    })

    it("answers 404 for a published article whose canonicalUrl is null or empty", async () => {
        await insertArticle({ slug: "no-url", status: "published", canonicalUrl: null })
        await insertArticle({ slug: "empty-url", status: "published", canonicalUrl: "" })

        for (const slug of ["no-url", "empty-url"]) {
            const response = await requestSlug(slug)

            expect(response.status, slug).toBe(404)
            expect(response.headers.get("location"), slug).toBeNull()
        }
    })

    it("answers 404 for a published article whose canonicalUrl is not an absolute http(s) URL", async () => {
        const urls = { "a-path": "/b1/studies", "bare-host": "zenn.dev/onclimb", blank: "   ", "other-scheme": "mailto:a@example.com" }
        for (const [slug, canonicalUrl] of Object.entries(urls)) {
            await insertArticle({ slug, status: "published", canonicalUrl })
        }

        for (const slug of Object.keys(urls)) {
            const response = await requestSlug(slug)

            expect(response.status, slug).toBe(404)
            expect(response.headers.get("location"), slug).toBeNull()
        }
    })

    it("lets a database failure propagate instead of answering 404", async () => {
        const fail = () => {
            throw new Error("database unavailable")
        }
        mocks.db = { select: fail, insert: fail, update: fail, delete: fail } as unknown as LibSQLDatabase<
            typeof schema
        >

        await expect(requestSlug("zenn-post")).rejects.toThrow("database unavailable")
    })
})
