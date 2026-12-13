// @vitest-environment jsdom
import fs from "node:fs"
import path from "node:path"
import * as React from "react"
import { describe, expect, it } from "vitest"

import { render } from "@/components/ds/__tests__/render"
import { OG_IMAGE_FONT_FAMILY, OG_IMAGE_TOKENS } from "@/lib/og-image"
import { getProjects, type Project } from "@/lib/portfolio"
import { LODGE_NAME } from "@/lib/seo"
import { PortfolioOgImage } from "../PortfolioOgImage"

/**
 * PortfolioOgImage contract tests: the markup ImageResponse draws for one project.
 *
 * It shows the title, the one-line description and the site name
 * (onclimb 山荘), every text in the design system typeface handed to
 * ImageResponse, with the background and text colors taken from the dark
 * --ds-* tokens of lib/og-image only, and no decoration (no shadow, gradient,
 * rounded corner, icon or image).
 *
 * The inline styles are read from the raw style attribute so the token values
 * are compared as written (jsdom would turn hex into rgb()).
 */

const SOURCE = path.resolve(__dirname, "../PortfolioOgImage.tsx")
const TOKENS = OG_IMAGE_TOKENS as Readonly<Record<string, string>>
const COLOR_VALUES = Object.values(TOKENS).filter((value) => value.startsWith("#")).map((v) => v.toLowerCase())

const PROJECTS = getProjects()
const byId = (id: string): Project => PROJECTS.find((project) => project.id === id)!

/** Style declarations of an element as written in its style attribute (property names in kebab case). */
function styleOf(el: Element): Record<string, string> {
    const out: Record<string, string> = {}
    for (const decl of (el.getAttribute("style") ?? "").split(";")) {
        const at = decl.indexOf(":")
        if (at === -1) continue
        out[decl.slice(0, at).trim().toLowerCase()] = decl.slice(at + 1).trim()
    }
    return out
}

/** The value of `property` on the nearest element from `el` up to `root` (self first) that declares it. */
function inherited(el: Element, property: string, root: Element): string | undefined {
    for (let cur: Element | null = el; cur; cur = cur.parentElement) {
        const value = styleOf(cur)[property]
        if (value !== undefined) return value
        if (cur === root) break
    }
    return undefined
}

/** The deepest element whose whole text equals `text`. */
function elementWithText(root: Element, text: string): Element {
    const found = [root, ...Array.from(root.querySelectorAll("*"))].filter((el) => el.textContent === text).pop()
    expect(found, `element with text ${text}`).toBeDefined()
    return found!
}

/** Elements that directly hold non-blank text. */
function textHolders(root: Element): Element[] {
    return [root, ...Array.from(root.querySelectorAll("*"))].filter((el) =>
        Array.from(el.childNodes).some((node) => node.nodeType === 3 && (node.textContent ?? "").trim() !== ""),
    )
}

const unquote = (value: string) => value.replace(/^["']|["']$/g, "").trim()
const lower = (value: string | undefined) => value?.toLowerCase()

function renderImage(project: Project): Element {
    const container = render(<PortfolioOgImage project={project} />)
    expect(container.children, "one root element").toHaveLength(1)
    return container.children[0]
}

describe.each(["noboru-note", "portfolio-site", "climbinsight"])("PortfolioOgImage of %s", (id) => {
    const project = byId(id)

    it("shows the title, the one-line description and the site name, each in its own element", () => {
        const root = renderImage(project)
        const title = elementWithText(root, project.title)
        const description = elementWithText(root, project.description)
        const site = elementWithText(root, LODGE_NAME)
        expect(new Set([title, description, site]).size).toBe(3)
    })

    it("fills the background with --ds-bg on the root", () => {
        const root = renderImage(project)
        expect(lower(styleOf(root)["background-color"] ?? styleOf(root)["background"])).toBe(
            TOKENS["--ds-bg"].toLowerCase(),
        )
    })

    it("draws the title in --ds-fg and the site name in --ds-accent", () => {
        const root = renderImage(project)
        expect(lower(inherited(elementWithText(root, project.title), "color", root))).toBe(
            TOKENS["--ds-fg"].toLowerCase(),
        )
        expect(lower(inherited(elementWithText(root, LODGE_NAME), "color", root))).toBe(
            TOKENS["--ds-accent"].toLowerCase(),
        )
    })

    it("draws every text in a color of the OG image tokens", () => {
        const root = renderImage(project)
        for (const el of textHolders(root)) {
            const color = lower(inherited(el, "color", root))
            expect(color, `color of ${el.textContent}`).toBeDefined()
            expect(COLOR_VALUES, `color of ${el.textContent}`).toContain(color)
        }
    })

    it("draws every text in the typeface handed to ImageResponse", () => {
        const root = renderImage(project)
        for (const el of textHolders(root)) {
            const family = inherited(el, "font-family", root)
            expect(family, `font-family of ${el.textContent}`).toBeDefined()
            expect(unquote(family!)).toBe(OG_IMAGE_FONT_FAMILY)
        }
    })

    it("adds no decoration: no shadow, gradient, rounded corner, opacity, icon or image", () => {
        const root = renderImage(project)
        expect(root.querySelector("img, svg, picture"), "no images or icons").toBeNull()
        for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
            const style = styleOf(el)
            for (const banned of ["box-shadow", "text-shadow", "border-radius", "background-image", "opacity", "filter"]) {
                expect(style[banned], `${banned} on ${el.tagName}`).toBeUndefined()
            }
            for (const [property, value] of Object.entries(style)) {
                expect(value, property).not.toMatch(/gradient|url\(/i)
                if (/color|background/.test(property)) {
                    expect(COLOR_VALUES, `${property} on ${el.tagName}`).toContain(value.toLowerCase())
                }
            }
        }
    })
})

describe("PortfolioOgImage spacing", () => {
    it("pads the root by --ds-space-5 and spaces the description by --ds-space-4", () => {
        const project = byId("noboru-note")
        const root = renderImage(project)
        expect(styleOf(root)["padding"]).toBe(TOKENS["--ds-space-5"])
        expect(styleOf(elementWithText(root, project.description))["margin-top"]).toBe(TOKENS["--ds-space-4"])
    })

    it("sets the line height of the title and the description to --ds-leading", () => {
        const project = byId("noboru-note")
        const root = renderImage(project)
        for (const text of [project.title, project.description]) {
            expect(styleOf(elementWithText(root, text))["line-height"]).toBe(TOKENS["--ds-leading"])
        }
    })
})

describe("PortfolioOgImage source", () => {
    it("writes no spacing, font size or line height number itself", () => {
        const source = fs.readFileSync(SOURCE, "utf-8")
        expect(source).not.toMatch(/\b(padding|margin\w*|gap|fontSize|lineHeight)\s*:\s*[\d.]+/)
    })

    it("writes no color value itself and takes the colors from the OG image tokens", () => {
        const source = fs.readFileSync(SOURCE, "utf-8")
        expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
        expect(source).not.toMatch(/\brgba?\(|\bhsla?\(/)
        expect(source).toMatch(/\bOG_IMAGE_TOKENS\b/)
    })
})
