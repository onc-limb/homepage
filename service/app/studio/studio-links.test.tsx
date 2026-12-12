import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// The studio shell checks the session and the top page may read the db, so both are replaced.
// The specifiers match the ones in layout.tsx / page.tsx.
const mocks = vi.hoisted(() => ({
    auth: vi.fn(),
    signOut: vi.fn(),
    redirect: vi.fn(),
}))

vi.mock("@/lib/auth", () => ({
    auth: mocks.auth,
    signOut: mocks.signOut,
}))

vi.mock("next/navigation", () => ({
    redirect: mocks.redirect,
}))

vi.mock("@/lib/db", () => {
    const chain = { from: vi.fn(async () => [{ count: 0 }]) }
    return { db: { select: vi.fn(() => chain) } }
})

import { db } from "@/lib/db"
import StudioLayout from "./layout"
import StudioPage from "./page"

beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue({ user: { email: "editor@example.com" } })
})

async function renderLayout() {
    const element = await StudioLayout({ children: <p>child content</p> })
    return renderToStaticMarkup(element)
}

async function renderPage() {
    const element = await StudioPage()
    return renderToStaticMarkup(element)
}

describe("StudioLayout", () => {
    it("has no link to the removed book management", async () => {
        const html = await renderLayout()

        expect(html).not.toContain('href="/studio/books"')
        expect(html).not.toContain("Books")
    })

    it("keeps the Studio home link, the site link, the sign-out button and the children", async () => {
        const html = await renderLayout()

        expect(html).toContain('href="/studio"')
        expect(html).toContain(">Studio<")
        expect(html).toContain('href="/"')
        expect(html).toContain("サイト")
        expect(html).toContain("サインアウト")
        expect(html).toContain("child content")
    })

    it("still sends a visitor without a session to the sign-in page", async () => {
        mocks.auth.mockResolvedValue(null)

        await renderLayout()

        expect(mocks.redirect).toHaveBeenCalledWith(
            `/api/auth/signin?callbackUrl=${encodeURIComponent("/studio")}`,
        )
    })
})

describe("StudioPage", () => {
    it("has no card nor link for the removed book management", async () => {
        const html = await renderPage()

        expect(html).not.toContain("/studio/books")
        expect(html).not.toContain("Books")
        expect(html).not.toContain("冊")
    })

    it("no longer reads the book count from the db", async () => {
        await renderPage()

        expect(db.select).not.toHaveBeenCalled()
    })

    it("keeps the heading and the description", async () => {
        const html = await renderPage()

        expect(html).toContain("Studio")
        expect(html).toContain("コンテンツ管理")
    })
})
