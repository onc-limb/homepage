import { createClient } from "@libsql/client"
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql"
import { beforeEach, describe, expect, it, vi } from "vitest"

import * as schema from "../db/schema"

// 共有 drizzle インスタンス（service/lib/db の `db`）を、テスト用のインメモリ DB に差し替える。
// getter 経由で参照することで、beforeEach で再生成した最新の DB を各テストから使える。
const mocks = vi.hoisted(() => ({
    db: null as unknown as LibSQLDatabase<typeof schema>,
}))

vi.mock("../db", () => ({
    get db() {
        return mocks.db
    },
}))

import * as articlesModule from "./index"
import {
    getArticleBySlug,
    getPublishedArticleBySlug,
    listArticles,
    listPublishedArticles,
    listPublishedArticlesByTag,
} from "./index"

// schema.ts の articles / article_tags / tags 定義に一致する DDL。
// db:push 相当のスキーマをインメモリ SQLite 上に再現し、cascade 検証のため外部キーを有効化する。
const DDL = `
PRAGMA foreign_keys = ON;
CREATE TABLE tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
);
CREATE TABLE articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    canonical_url TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    CONSTRAINT articles_status_check CHECK (status IN ('draft', 'published'))
);
CREATE TABLE article_tags (
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (article_id, tag_id)
);
`

async function insertTag(name: string): Promise<number> {
    const [tag] = await mocks.db.insert(schema.tags).values({ name }).returning()
    return tag.id
}

// 書き込み用の関数は撤去したので、読み取りのテストの準備は表へ直接入れる。
async function insertArticle(input: {
    slug: string
    status: "draft" | "published"
    tagIds?: number[]
}): Promise<number> {
    const [article] = await mocks.db
        .insert(schema.articles)
        .values({ slug: input.slug, title: "T", body: "B", status: input.status })
        .returning()
    if (input.tagIds && input.tagIds.length > 0) {
        await mocks.db
            .insert(schema.articleTags)
            .values(input.tagIds.map((tagId) => ({ articleId: article.id, tagId })))
    }
    return article.id
}

// データ取得層が「握りつぶし」をしていないことを検証するための、必ず失敗する DB スタブ。
// どのクエリビルダ入口（select/insert/update/delete）を叩いても即座に例外を投げるため、
// data-access 関数がエラーを catch して空値へ潰していれば reject にならず、テストが落ちる。
function throwingDb(message = "database unavailable"): LibSQLDatabase<typeof schema> {
    const fail = () => {
        throw new Error(message)
    }
    return {
        select: fail,
        insert: fail,
        update: fail,
        delete: fail,
    } as unknown as LibSQLDatabase<typeof schema>
}

beforeEach(async () => {
    const client = createClient({ url: ":memory:" })
    await client.executeMultiple(DDL)
    mocks.db = drizzle(client, { schema })
})

describe("articles data access", () => {
    it("no longer exports the write functions used by the retired studio", () => {
        for (const name of ["createArticle", "updateArticle", "deleteArticle", "setArticleStatus"]) {
            expect(articlesModule, name).not.toHaveProperty(name)
        }
    })

    it("lists all articles for admin but only published for the public list", async () => {
        await insertArticle({ slug: "pub", status: "published" })
        await insertArticle({ slug: "dft", status: "draft" })

        const all = await listArticles()
        const published = await listPublishedArticles()

        expect(all.map((a) => a.slug).sort()).toEqual(["dft", "pub"])
        expect(published.map((a) => a.slug)).toEqual(["pub"])
    })

    it("fetches an article by slug, published-only for the redirect of old blog URLs", async () => {
        const tsId = await insertTag("typescript")
        await insertArticle({ slug: "draft-post", status: "draft" })
        await insertArticle({ slug: "public-post", status: "published", tagIds: [tsId] })

        // 管理用は draft でも引ける。
        expect(await getArticleBySlug("draft-post")).not.toBeNull()
        // 公開用は draft を返さない。
        expect(await getPublishedArticleBySlug("draft-post")).toBeNull()

        const publicView = await getPublishedArticleBySlug("public-post")
        expect(publicView?.slug).toBe("public-post")
        expect(publicView?.tags).toEqual([{ id: tsId, name: "typescript" }])
    })

    it("filters published articles by tag id and tag slug", async () => {
        const tsId = await insertTag("typescript")
        const goId = await insertTag("go")

        await insertArticle({ slug: "ts-pub", status: "published", tagIds: [tsId] })
        await insertArticle({ slug: "go-pub", status: "published", tagIds: [goId] })
        // 同じタグでも draft は絞り込み結果に出ない。
        await insertArticle({ slug: "ts-draft", status: "draft", tagIds: [tsId] })

        const byId = await listPublishedArticlesByTag({ tagId: tsId })
        expect(byId.map((a) => a.slug)).toEqual(["ts-pub"])

        const bySlug = await listPublishedArticlesByTag({ tagSlug: "go" })
        expect(bySlug.map((a) => a.slug)).toEqual(["go-pub"])
    })
})

/**
 * エラー伝播（握りつぶし禁止）契約テスト。
 *
 * getPublishedArticleBySlug は、旧 URL /blog/[slug] の Route Handler（canonicalUrl への
 * リダイレクト）の土台になっている。DB アクセスが失敗したとき、関数がその例外を catch して
 * 空配列 / null に潰してしまうと、DB 障害が「記事が無い（404）」と区別できなくなる。
 * 残した読み取り用の関数も同じ契約を持つ。
 *
 * ここでは必ず失敗する DB スタブ（throwingDb）を差し込み、各公開関数が
 * 「reject（例外伝播）」することを固定する。これにより:
 *   - 「見つからない（空一覧 / null）」という意図的フォールバックは既存テストで維持しつつ、
 *   - 「本来障害として見せるべき DB 障害」は throw される、
 * という 2 つの経路の切り分けを回帰的に守る。
 */
describe("error propagation (no swallowing)", () => {
    it("rejects when the published list query fails (does not swallow into [])", async () => {
        mocks.db = throwingDb()
        await expect(listPublishedArticles()).rejects.toThrow("database unavailable")
    })

    it("rejects when the published article-by-slug query fails (does not swallow into null)", async () => {
        // Given the DB is unavailable when the /blog/[slug] Route Handler fetches the article
        // When getPublishedArticleBySlug runs
        // Then it rejects (a DB fault must not be indistinguishable from a missing article)
        mocks.db = throwingDb()
        await expect(getPublishedArticleBySlug("hello-world")).rejects.toThrow("database unavailable")
    })

    it("rejects when the tag-filtered published list query fails", async () => {
        mocks.db = throwingDb()
        await expect(listPublishedArticlesByTag({ tagSlug: "typescript" })).rejects.toThrow("database unavailable")
        await expect(listPublishedArticlesByTag({ tagId: 1 })).rejects.toThrow("database unavailable")
    })

    it("rejects when the admin article list query fails", async () => {
        mocks.db = throwingDb()
        await expect(listArticles()).rejects.toThrow("database unavailable")
    })

    it("rejects when the admin article-by-slug query fails", async () => {
        mocks.db = throwingDb()
        await expect(getArticleBySlug("hello-world")).rejects.toThrow("database unavailable")
    })
})
