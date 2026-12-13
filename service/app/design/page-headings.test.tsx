// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server"
import { beforeAll, describe, expect, it } from "vitest"

import DesignPage from "./page"

// The base CSS no longer gives h1-h4 a font weight, so the /design headings
// carry font-medium themselves and keep the weight they had (500).

let root: HTMLElement

beforeAll(async () => {
    root = document.createElement("div")
    root.innerHTML = renderToStaticMarkup(await DesignPage())
})

const FONT_WEIGHT = /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/
const weightClasses = (el: Element) => Array.from(el.classList).filter((cls) => FONT_WEIGHT.test(cls))

/** The page's own headings: the page title, each frame title and each sample title. */
function pageHeadings(): HTMLElement[] {
    const title = root.querySelector<HTMLElement>("main > h1")
    const frames = Array.from(root.querySelectorAll<HTMLElement>("main section[data-theme]"))
    const frameTitles = frames.map((frame) => frame.querySelector<HTMLElement>(":scope > h2"))
    const sampleTitles = frames.flatMap((frame) =>
        Array.from(frame.querySelectorAll<HTMLElement>(":scope > section > h3")),
    )
    return [title, ...frameTitles, ...sampleTitles].filter((el): el is HTMLElement => el !== null)
}

describe("/design page headings", () => {
    it("finds the page title, both frame titles and the sample titles", () => {
        const headings = pageHeadings()
        expect(headings.filter((el) => el.tagName === "H1")).toHaveLength(1)
        expect(headings.filter((el) => el.tagName === "H2")).toHaveLength(2)
        expect(headings.filter((el) => el.tagName === "H3").length).toBeGreaterThan(1)
    })

    it.each(["H1", "H2", "H3"])("gives every %s of the page exactly font-medium", (tag) => {
        const headings = pageHeadings().filter((el) => el.tagName === tag)
        for (const heading of headings) {
            expect(weightClasses(heading), heading.textContent ?? tag).toEqual(["font-medium"])
        }
    })

    it("keeps the size classes of the page headings", () => {
        const [title, ...rest] = pageHeadings()
        expect(title.classList.contains("text-ds-xl")).toBe(true)
        for (const heading of rest) {
            const size = heading.tagName === "H2" ? "text-ds-lg" : "text-ds-base"
            expect(heading.classList.contains(size), heading.textContent ?? "").toBe(true)
        }
    })
})
