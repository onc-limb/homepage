// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ThemeProvider } from "@/components/theme"
import { SITE_NAME } from "@/lib/seo"
import { render } from "../../ds/__tests__/render"
import Header from "../Header"

const navigation = vi.hoisted(() => ({
    usePathname: vi.fn<() => string | null>(),
    useSelectedLayoutSegment: vi.fn<() => string | null>(),
}))
vi.mock("next/navigation", () => navigation)

// next/link -> plain anchor so href / text assertions work under a static render.
vi.mock("next/link", () => ({
    default: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}))

function renderHeaderAt(pathname: string): HTMLElement {
    navigation.usePathname.mockReturnValue(pathname)
    // Below the root layout: the first segment of the page, null on the top page.
    navigation.useSelectedLayoutSegment.mockReturnValue(pathname.split("/")[1] || null)
    const headers = render(
        <ThemeProvider>
            <Header />
        </ThemeProvider>
    ).querySelectorAll("header")
    expect(headers).toHaveLength(1)
    return headers[0]
}

function promptTexts(header: HTMLElement): string[] {
    return Array.from(header.querySelectorAll('a[href="/"]'))
        .map((a) => a.textContent ?? "")
        .filter((text) => text.startsWith("guest@"))
}

beforeEach(() => {
    navigation.usePathname.mockReset()
    navigation.useSelectedLayoutSegment.mockReset()
})

describe("Header prompt", () => {
    it.each([
        ["/", `guest@${SITE_NAME}:~$`],
        ["/2f/skills", `guest@${SITE_NAME}:~/2f/skills$`],
        ["/3f/portfolios", `guest@${SITE_NAME}:~/3f/portfolios$`],
        ["/3f/portfolios/climbinsight", `guest@${SITE_NAME}:~/3f/portfolios/climbinsight$`],
        ["/portfolio", `guest@${SITE_NAME}:~/portfolio$`],
    ])("shows the prompt of the current page %s as a home link", (pathname, expected) => {
        expect(promptTexts(renderHeaderAt(pathname))).toEqual([expected])
    })

    it("marks 3F for a portfolio detail page in the desktop navigation", () => {
        const header = renderHeaderAt("/3f/portfolios/climbinsight")
        const current = Array.from(header.querySelectorAll('nav a[aria-current="page"]'))
        expect(current.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([["/3f", "3F 作品・考え"]])
    })
})

describe("Header surface", () => {
    it("uses the opaque ds background with a bottom rule", () => {
        const classes = Array.from(renderHeaderAt("/").classList)
        expect(classes).toEqual(expect.arrayContaining(["bg-ds-bg", "border-b", "border-ds-border"]))
    })

    it("does not blur or use a translucent background", () => {
        const classes = Array.from(renderHeaderAt("/").classList)
        expect(classes).not.toContain("site-header")
        expect(classes.filter((c) => /backdrop/.test(c))).toEqual([])
        // Tailwind opacity modifiers such as bg-ds-bg/80 make the surface translucent.
        expect(classes.filter((c) => /^bg-.*\/\d+$/.test(c))).toEqual([])
    })
})

describe("Header controls", () => {
    it("renders the theme toggle and the mobile menu door", () => {
        const header = renderHeaderAt("/")
        const texts = Array.from(header.querySelectorAll("button")).map((b) => b.textContent ?? "")
        // The static render uses the server snapshot (DEFAULT_THEME = dark).
        expect(texts.some((t) => t.includes("表示: ダーク")), "theme toggle").toBe(true)
        expect(texts, "menu door").toContain("メニュー")
    })
})

// The HTML of a URL that does not exist is drawn ahead at /_not-found, while the browser has the real URL.
describe("Header on the 404 of a URL that does not exist", () => {
    let container: HTMLDivElement
    let root: Root | undefined

    const page = (
        <ThemeProvider>
            <Header />
        </ThemeProvider>
    )
    const currentItems = () => Array.from(container.querySelectorAll("[aria-current]"))

    beforeEach(() => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
        // The OS prefers dark, the theme of the server HTML.
        vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query }))
        document.documentElement.setAttribute("data-theme", "dark")
        navigation.useSelectedLayoutSegment.mockReturnValue("/_not-found")
        navigation.usePathname.mockReturnValue("/_not-found")
        container = document.createElement("div")
        document.body.append(container)
        container.innerHTML = renderToString(page)
    })
    afterEach(async () => {
        await act(async () => root?.unmount())
        root = undefined
        container.remove()
        document.documentElement.removeAttribute("data-theme")
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
    })

    it("shows the home prompt and marks no item in the server HTML", () => {
        expect(promptTexts(container)).toEqual([`guest@${SITE_NAME}:~$`])
        expect(container.querySelectorAll("nav a").length).toBeGreaterThan(0)
        expect(currentItems()).toEqual([])
    })

    it.each(["/no-such-page", "/2f/no-such-page"])("hydrates at %s without a mismatch and stays the same", async (url) => {
        const onRecoverableError = vi.fn()
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
        navigation.usePathname.mockReturnValue(url)
        await act(async () => {
            root = hydrateRoot(container, page, { onRecoverableError })
        })
        // A different text is a recoverable error; a different attribute only goes to console.error.
        expect(onRecoverableError).not.toHaveBeenCalled()
        expect(consoleError).not.toHaveBeenCalled()
        expect(promptTexts(container)).toEqual([`guest@${SITE_NAME}:~$`])

        expect(container.querySelectorAll("nav")).toHaveLength(1)
        const menu = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "メニュー")!
        await act(async () => menu.click())
        expect(container.querySelectorAll("nav"), "the wide and the narrow navigation").toHaveLength(2)
        expect(currentItems()).toEqual([])
    })
})
