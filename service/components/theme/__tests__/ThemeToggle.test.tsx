// @vitest-environment jsdom
import { act } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { NARROW_SCREEN_ONLY, WIDE_SCREEN_ONLY_INLINE } from "@/components/ds/screen-styles"
import { PREFERS_DARK_QUERY, THEME_STORAGE_KEY } from "@/lib/theme"
import { ThemeProvider } from "../ThemeProvider"
import { ThemeToggle } from "../ThemeToggle"

let container: HTMLDivElement
let root: Root

/** Stubs the OS colour scheme; only the dark-scheme query can match. */
function stubOsDark(dark: boolean) {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: dark && query === PREFERS_DARK_QUERY, media: query }))
}

function button(): HTMLButtonElement {
    const buttons = container.querySelectorAll("button")
    expect(buttons).toHaveLength(1)
    return buttons[0]
}

/** The single element under the button carrying every class of `classes`. */
function withClasses(classes: string): HTMLElement {
    const tokens = classes.split(/\s+/).filter(Boolean)
    const found = Array.from(button().querySelectorAll<HTMLElement>("*")).filter((el) =>
        tokens.every((t) => el.classList.contains(t))
    )
    expect(found, classes).toHaveLength(1)
    return found[0]
}
const wideLabel = () => withClasses(WIDE_SCREEN_ONLY_INLINE).textContent
const narrowLabel = () => withClasses(NARROW_SCREEN_ONLY).textContent

const toggle = (
    <ThemeProvider>
        <ThemeToggle />
    </ThemeProvider>
)

async function renderToggle() {
    await act(async () => root.render(toggle))
}

const applied = () => document.documentElement.getAttribute("data-theme")

/** The page as the visitor who chose `theme` finds it: saved, and applied by themeBootScript. */
function choose(theme: string) {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
    document.documentElement.setAttribute("data-theme", theme)
}

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    localStorage.clear()
    document.documentElement.removeAttribute("data-theme")
    stubOsDark(false)
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
})
afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    localStorage.clear()
    document.documentElement.removeAttribute("data-theme")
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe("ThemeToggle label", () => {
    it.each([
        ["light", "表示: ライト", "ライト"],
        ["dark", "表示: ダーク", "ダーク"],
    ])("shows the current theme %s as a small door with wide and narrow texts", async (theme, wide, narrow) => {
        choose(theme)
        await renderToggle()
        expect(button().getAttribute("type")).toBe("button")
        const doorClasses = [button(), ...Array.from(button().querySelectorAll("*"))].flatMap((e) =>
            Array.from(e.classList)
        )
        expect(doorClasses.filter((c) => c === "border-ds-door"), "small door frame").toHaveLength(1)
        expect(doorClasses, "not the large door").not.toContain("border-ds-door-lg")
        expect(button().querySelector('svg:not([data-part="planks"])'), "no icons").toBeNull()
        expect(button().hasAttribute("aria-label")).toBe(false)
        expect(wideLabel()).toBe(wide)
        expect(narrowLabel()).toBe(narrow)
        expect(withClasses(WIDE_SCREEN_ONLY_INLINE).classList.contains(NARROW_SCREEN_ONLY)).toBe(false)
    })

    it("no longer uses the theme-toggle class", async () => {
        await renderToggle()
        expect(container.querySelector('[class*="theme-toggle"]')).toBeNull()
    })
})

describe("ThemeToggle switching", () => {
    it("switches data-theme, saves the choice and updates the label", async () => {
        choose("dark")
        await renderToggle()
        await act(async () => button().click())
        expect(document.documentElement.getAttribute("data-theme")).toBe("light")
        expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light")
        expect(narrowLabel()).toBe("ライト")
        expect(wideLabel()).toBe("表示: ライト")
        await act(async () => button().click())
        expect(document.documentElement.getAttribute("data-theme")).toBe("dark")
        expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark")
        expect(narrowLabel()).toBe("ダーク")
    })
})

describe("ThemeProvider without a saved choice", () => {
    it.each([
        [false, "ライト"],
        [true, "ダーク"],
    ])("follows the OS setting (prefers dark: %s)", async (dark, narrow) => {
        stubOsDark(dark)
        await renderToggle()
        expect(narrowLabel()).toBe(narrow)
    })
})

// On a 404 the browser draws the whole page again, so <html> is back to the served data-theme
// and themeBootScript does not run.
describe("ThemeProvider on the first render", () => {
    const onThemeChange = vi.fn()
    beforeEach(() => {
        onThemeChange.mockClear()
        document.addEventListener("themechange", onThemeChange)
    })
    afterEach(() => document.removeEventListener("themechange", onThemeChange))

    it.each([
        ["the saved light", "light", true, "dark", "light", "ライト"],
        ["the saved dark", "dark", false, "light", "dark", "ダーク"],
        ["the light OS setting", null, false, "dark", "light", "ライト"],
        ["the dark OS setting", null, true, "light", "dark", "ダーク"],
    ])("corrects data-theme to %s", async (_label, saved, osDark, served, expected, narrow) => {
        if (saved !== null) localStorage.setItem(THEME_STORAGE_KEY, saved)
        stubOsDark(osDark)
        document.documentElement.setAttribute("data-theme", served)
        await renderToggle()
        expect(applied()).toBe(expected)
        expect(narrowLabel()).toBe(narrow)
        expect(onThemeChange).toHaveBeenCalledTimes(1)
    })

    it.each([
        ["the saved choice", "light", true, "light"],
        ["the OS setting", null, true, "dark"],
    ])("leaves data-theme alone when it already matches %s", async (_label, saved, osDark, theme) => {
        if (saved !== null) localStorage.setItem(THEME_STORAGE_KEY, saved)
        stubOsDark(osDark)
        document.documentElement.setAttribute("data-theme", theme)
        const setAttribute = vi.spyOn(document.documentElement, "setAttribute")
        await renderToggle()
        expect(applied()).toBe(theme)
        expect(setAttribute).not.toHaveBeenCalled()
        expect(onThemeChange).not.toHaveBeenCalled()
    })

    it("follows the OS setting when localStorage throws", async () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new Error("blocked")
        })
        document.documentElement.setAttribute("data-theme", "dark")
        await renderToggle()
        expect(applied()).toBe("light")
        expect(narrowLabel()).toBe("ライト")
    })

    it("does not undo a later switch that could not be saved", async () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new Error("blocked")
        })
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {})
        document.documentElement.setAttribute("data-theme", "light")
        await renderToggle()
        await act(async () => button().click())
        expect(applied()).toBe("dark")
        expect(narrowLabel()).toBe("ダーク")
    })

    it("corrects data-theme and the label after hydrating the server HTML, without a mismatch", async () => {
        localStorage.setItem(THEME_STORAGE_KEY, "light")
        document.documentElement.setAttribute("data-theme", "dark")
        // The container is free for hydrateRoot only after the root of beforeEach is gone.
        await act(async () => root.unmount())
        container.innerHTML = renderToString(toggle)
        expect(narrowLabel()).toBe("ダーク")

        const onRecoverableError = vi.fn()
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
        await act(async () => {
            root = hydrateRoot(container, toggle, { onRecoverableError })
        })
        expect(onRecoverableError).not.toHaveBeenCalled()
        expect(consoleError).not.toHaveBeenCalled()
        expect(applied()).toBe("light")
        expect(narrowLabel()).toBe("ライト")
    })
})
