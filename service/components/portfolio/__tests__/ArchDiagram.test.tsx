// @vitest-environment jsdom
import * as React from "react"
import { describe, expect, it } from "vitest"

import { BOXED_SURFACE } from "@/components/ds/surface-styles"
import { render } from "../../ds/__tests__/render"
import { ArchDiagram } from "../ArchDiagram"

import { parseColorTokens, readSpec } from "@/lib/__tests__/design-system-spec"

/**
 * ArchDiagram contract tests.
 *
 * The diagram shows only what the repository says about the site today:
 * Next.js on Cloudflare Workers via OpenNext, deployed by Workers Builds from
 * the GitHub repository, Turso (libSQL) for the contacts and the article
 * redirects, and Slack / the send_email binding for the contact notices.
 * Nothing it cannot confirm (R2, KV, D1, an AI API, RSS, GitHub Actions,
 * NextAuth, Next.js 15) is drawn or described.
 *
 * The svg is one image with a Japanese name and a text description, tied to
 * it with aria-describedby, that names every box and every flow. The box
 * borders and the cluster lines use fg-muted (accent for the main box), which
 * are 3:1 or more against bg and surface in both themes.
 *
 * It is still drawn with ds tokens only: colors come from fill-ds-* /
 * stroke-ds-* / text-ds-* / border-ds-* / bg-ds-* classes, text from the ds
 * font classes, the frame from the shared boxed surface. No inline styles, no
 * rounded corners, no animation class, no old CSS variables.
 */

/** Cluster labels, in document order. */
const CLUSTERS = ["利用者", "Cloudflare", "外部のサービス", "GitHub"]

/** Box labels, in document order. */
const BOXES = [
    "利用者",
    "Cloudflare Workers",
    "メール送信",
    "Workers Builds",
    "Turso",
    "Slack",
    "GitHub リポジトリ",
]

/** The flows: from box, to box, label. Request flows are dashed accent, deploy flows solid fg-muted. */
const REQUEST_FLOWS = [
    ["利用者", "Cloudflare Workers", "HTTPS"],
    ["Cloudflare Workers", "Turso", "保存・参照"],
    ["Cloudflare Workers", "Slack", "問い合わせの通知"],
    ["Cloudflare Workers", "メール送信", "問い合わせの通知"],
] as const
const DEPLOY_FLOWS = [
    ["GitHub リポジトリ", "Workers Builds", "main へのマージ"],
    ["Workers Builds", "Cloudflare Workers", "デプロイ"],
] as const
const FLOWS = [...REQUEST_FLOWS, ...DEPLOY_FLOWS]

/** Things the repository does not confirm; they must not appear in the drawing or the description. */
const NOT_DRAWN = [
    "R2",
    "KV",
    "D1",
    "OpenAI",
    "Anthropic",
    "RSS",
    "GitHub Actions",
    "NextAuth",
    "Next.js 15",
    "Cloudflare Pages",
    "news",
    "ニュース",
]

/** Old English legend entries. */
const OLD_LEGEND = ["Core compute", "Storage / external", "request flow", "scheduled / deploy"]

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/

function diagram() {
    const root = render(<ArchDiagram />)
    const frame = root.firstElementChild as HTMLElement
    const svg = root.querySelector("svg")!
    return { root, frame, svg }
}

const allElements = (root: Element) => Array.from(root.querySelectorAll("*"))

/** The element the svg's aria-describedby points at. */
function description(root: Element, svg: SVGSVGElement): Element {
    const id = svg.getAttribute("aria-describedby")
    expect(id, "aria-describedby").toBeTruthy()
    const el = Array.from(root.querySelectorAll("[id]")).find((candidate) => candidate.id === id) ?? null
    expect(el, `#${id}`).not.toBeNull()
    return el!
}

/** Drawn texts only (the description is not drawn). */
const drawnTexts = (svg: SVGSVGElement) => Array.from(svg.querySelectorAll("text"))

/** Box rects: filled with the page ground. */
const boxRects = (svg: SVGSVGElement) => Array.from(svg.querySelectorAll("rect")).filter((r) => r.getAttribute("fill") !== "none")
/** Cluster rects: no fill, dashed. */
const clusterRects = (svg: SVGSVGElement) =>
    Array.from(svg.querySelectorAll("rect")).filter((r) => r.getAttribute("fill") === "none")

/** The first text after a rect is its label. */
function labelOf(rect: Element): string | null {
    let next = rect.nextElementSibling
    while (next && next.tagName !== "text") next = next.nextElementSibling
    return next?.textContent ?? null
}

/** Connection paths: every path outside the marker. */
const connections = (svg: SVGSVGElement) => Array.from(svg.querySelectorAll("path")).filter((p) => !p.closest("marker"))

/** --ds-* name of a ds color class (stroke-ds-fg-muted -> --ds-fg-muted). */
const tokenOf = (cls: string) => `--ds-${cls.replace(/^(fill|stroke|bg|border|text)-ds-/, "")}`

function luminance(hex: string): number {
    const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
}

describe("ArchDiagram content", () => {
    it("keeps the svg as one image with a Japanese name", () => {
        const { root, svg } = diagram()
        expect(root.querySelectorAll("svg")).toHaveLength(1)
        expect(svg.getAttribute("role")).toBe("img")
        expect(svg.getAttribute("aria-label")).toBe("このサイト（onc-limb.com）の構成図")
        expect(svg.getAttribute("aria-label")).toMatch(JAPANESE)
    })

    it("draws the four clusters with their labels", () => {
        const { svg } = diagram()
        const clusters = clusterRects(svg)
        expect(clusters.map(labelOf)).toEqual(CLUSTERS)
        for (const rect of clusters) expect(rect.hasAttribute("stroke-dasharray"), labelOf(rect) ?? "").toBe(true)
    })

    it("draws exactly the boxes of the site today, in order", () => {
        const { svg } = diagram()
        expect(boxRects(svg).map(labelOf)).toEqual(BOXES)
        // the box labels are the bold texts
        expect(drawnTexts(svg).filter((t) => t.classList.contains("font-bold")).map((t) => t.textContent)).toEqual(BOXES)
    })

    it("draws one arrow per flow: dashed request flows and solid deploy flows", () => {
        const { svg } = diagram()
        const paths = connections(svg)
        expect(paths).toHaveLength(FLOWS.length)
        for (const path of paths) {
            expect(path.getAttribute("marker-end"), path.getAttribute("d") ?? "").toBe("url(#arr)")
        }
        const dashed = paths.filter((p) => p.hasAttribute("stroke-dasharray"))
        const solid = paths.filter((p) => !p.hasAttribute("stroke-dasharray"))
        expect(dashed).toHaveLength(REQUEST_FLOWS.length)
        expect(solid).toHaveLength(DEPLOY_FLOWS.length)
        for (const p of dashed) expect(p.classList.contains("stroke-ds-accent"), p.getAttribute("d") ?? "").toBe(true)
        for (const p of solid) expect(p.classList.contains("stroke-ds-fg-muted"), p.getAttribute("d") ?? "").toBe(true)
    })

    it("labels the flows", () => {
        const { svg } = diagram()
        const texts = drawnTexts(svg).map((t) => t.textContent ?? "")
        for (const [, , label] of FLOWS) {
            expect(texts.some((t) => t.includes(label)), label).toBe(true)
        }
    })

    it("draws and describes nothing the repository does not confirm", () => {
        const { frame } = diagram()
        const text = frame.textContent ?? ""
        for (const word of NOT_DRAWN) expect(text, word).not.toContain(word)
    })

    it("ties a Japanese description of every box and flow to the svg", () => {
        const { root, svg } = diagram()
        const desc = description(root, svg)
        // the description belongs to the diagram itself, so the page still has one svg
        expect(svg.contains(desc)).toBe(true)
        expect(desc.tagName.toLowerCase()).toBe("desc")
        const text = desc.textContent ?? ""
        expect(text).toMatch(JAPANESE)
        for (const box of BOXES) expect(text, box).toContain(box)
        for (const [from, to, label] of FLOWS) {
            const flow = `${from} → ${to}`
            expect(text, flow).toContain(from)
            expect(text, flow).toContain(to)
            expect(text, flow).toContain(label)
        }
    })

    it("keeps four Japanese legend entries below the svg", () => {
        const { frame, svg } = diagram()
        const legend = Array.from(frame.children).filter((el) => el !== svg)
        expect(legend).toHaveLength(1)
        const entries = Array.from(legend[0].children)
        expect(entries).toHaveLength(4)
        for (const entry of entries) expect(entry.textContent ?? "").toMatch(JAPANESE)
        const text = legend[0].textContent ?? ""
        for (const old of OLD_LEGEND) expect(text, old).not.toContain(old)
    })
})

describe("ArchDiagram line contrast", () => {
    const tokens = parseColorTokens(readSpec())
    const valueOf = (name: string, theme: "light" | "dark") => {
        const token = tokens.find((t) => t.name === name)
        expect(token, name).toBeDefined()
        return token![theme]
    }

    it("draws the box borders in fg-muted and the main box in accent, on the page ground", () => {
        const { svg } = diagram()
        for (const rect of boxRects(svg)) {
            const label = labelOf(rect) ?? ""
            expect(rect.classList.contains("fill-ds-bg"), `${label} fill`).toBe(true)
            const expected = label === "Cloudflare Workers" ? "stroke-ds-accent" : "stroke-ds-fg-muted"
            expect(Array.from(rect.classList).filter((c) => c.startsWith("stroke-ds-")), label).toEqual([expected])
        }
    })

    it("draws the cluster lines in fg-muted", () => {
        const { svg } = diagram()
        for (const rect of clusterRects(svg)) {
            expect(Array.from(rect.classList).filter((c) => c.startsWith("stroke-ds-")), labelOf(rect) ?? "").toEqual([
                "stroke-ds-fg-muted",
            ])
        }
    })

    it("uses neither border token inside the frame", () => {
        // the frame itself keeps the shared boxed surface (border-ds-border); its contents do not use it
        const { frame } = diagram()
        const classes = allElements(frame).flatMap((el) => Array.from(el.classList))
        expect(classes.filter((c) => /-ds-border(-strong)?$/.test(c))).toEqual([])
    })

    it("draws the legend swatches with the same tokens as the boxes", () => {
        const { frame } = diagram()
        expect(frame.querySelector(".border-ds-accent"), "accent swatch").not.toBeNull()
        expect(frame.querySelector(".border-ds-fg-muted"), "fg-muted swatch").not.toBeNull()
    })

    it.each(["light", "dark"] as const)("keeps every rect line 3:1 or more against bg and surface (%s)", (theme) => {
        const { svg } = diagram()
        const strokes = new Set(
            Array.from(svg.querySelectorAll("rect")).flatMap((r) =>
                Array.from(r.classList).filter((c) => c.startsWith("stroke-ds-")),
            ),
        )
        expect(strokes.size).toBeGreaterThan(0)
        for (const stroke of strokes) {
            for (const ground of ["--ds-bg", "--ds-surface"]) {
                const ratio = contrastRatio(valueOf(tokenOf(stroke), theme), valueOf(ground, theme))
                expect(ratio, `${stroke} on ${ground} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3)
            }
        }
    })
})

describe("ArchDiagram ds tokens", () => {
    it("frames the diagram with the shared boxed surface", () => {
        const { frame } = diagram()
        for (const cls of BOXED_SURFACE.split(" ")) {
            expect(frame.classList.contains(cls), cls).toBe(true)
        }
    })

    it("has no inline styles, rounded corners, old CSS variables or animation class", () => {
        const { root } = diagram()
        expect(root.querySelector("[style]"), "no inline styles").toBeNull()
        expect(root.querySelector("[rx], [ry]"), "no rounded rects").toBeNull()
        for (const el of allElements(root)) {
            for (const attr of Array.from(el.attributes)) {
                expect(attr.value, `${el.tagName} ${attr.name}`).not.toMatch(/var\(--/)
            }
            // fonts come from classes, not from svg presentation attributes
            for (const name of ["font-family", "font-size", "letter-spacing", "font-weight"]) {
                expect(el.hasAttribute(name), `${el.tagName} ${name}`).toBe(false)
            }
        }
        const banned = allElements(root)
            .flatMap((el) => Array.from(el.classList))
            .filter((c) => /rounded|shadow|gradient|backdrop|opacity|animate|transition|arch-flow|\/\d+$|\[/.test(c))
        expect(banned).toEqual([])
    })

    it("colors the shapes and the text with ds classes only", () => {
        const { svg } = diagram()
        for (const el of Array.from(svg.querySelectorAll("rect, path, text"))) {
            const label = `${el.tagName} ${el.getAttribute("d") ?? el.getAttribute("x") ?? ""} ${el.textContent}`
            const fill = el.getAttribute("fill")
            const stroke = el.getAttribute("stroke")
            // the only presentation color left is "none" (no fill)
            expect(fill === null || fill === "none", `${label} fill=${fill}`).toBe(true)
            expect(stroke, `${label} stroke`).toBeNull()
            const classes = Array.from(el.classList)
            const colorClasses = classes.filter((c) => /^(fill|stroke)-/.test(c) && !/^stroke-\d/.test(c))
            for (const c of colorClasses) expect(c, label).toMatch(/^(fill|stroke)-ds-/)
            if (el.tagName === "text") {
                expect(colorClasses.some((c) => c.startsWith("fill-ds-")), `${label} text color`).toBe(true)
                expect(classes, label).toContain("font-ds")
            } else if (fill !== "none") {
                expect(colorClasses.some((c) => c.startsWith("fill-ds-")), `${label} fill color`).toBe(true)
            }
            if (el.tagName !== "text" && !(el.tagName === "path" && el.closest("marker") !== null)) {
                expect(colorClasses.some((c) => c.startsWith("stroke-ds-")), `${label} stroke color`).toBe(true)
            }
        }
    })

    it("draws every line 1px wide", () => {
        const { svg } = diagram()
        for (const el of Array.from(svg.querySelectorAll("[stroke-width]"))) {
            expect(el.getAttribute("stroke-width"), `${el.tagName} ${el.getAttribute("d") ?? ""}`).toBe("1")
        }
    })

    it("draws the main box in the accent color and the other boxes without it", () => {
        const { svg } = diagram()
        for (const rect of boxRects(svg)) {
            const label = labelOf(rect) ?? ""
            expect(rect.classList.contains("stroke-ds-accent"), label).toBe(label === "Cloudflare Workers")
        }
    })

    it("colors the legend with ds classes and draws the swatches as plain bordered blocks", () => {
        const { frame, svg } = diagram()
        const legend = allElements(frame).filter((el) => !svg.contains(el) && el !== svg)
        expect(legend.length).toBeGreaterThan(0)
        const classes = legend.flatMap((el) => Array.from(el.classList))
        const colors = classes.filter((c) => /^(text|bg|border)-/.test(c) && !/^border(-[tblrxy])?$/.test(c))
        const nonDs = colors.filter(
            (c) => !/^(text|bg|border(-[tblrxy])?)-ds-/.test(c) && !/^border-(dashed|solid|dotted)$/.test(c),
        )
        expect(nonDs).toEqual([])
        expect(frame.querySelector(".border-ds-accent"), "accent swatch").not.toBeNull()
        expect(frame.querySelector(".border-dashed"), "dashed line sample").not.toBeNull()
    })
})

describe("ArchDiagram layout", () => {
    it("starts every box 50 or more below the top of its cluster, under the cluster label", () => {
        // The cluster label sits at y + 22, so a box closer than 50 to the top covers it.
        const { svg } = diagram()
        const num = (el: Element, name: string) => Number(el.getAttribute(name))
        for (const cluster of clusterRects(svg)) {
            const [cx, cy, cw, ch] = ["x", "y", "width", "height"].map((name) => num(cluster, name))
            for (const box of boxRects(svg)) {
                const [bx, by] = [num(box, "x"), num(box, "y")]
                if (bx < cx || bx > cx + cw || by < cy || by > cy + ch) continue
                expect(by - cy, `${labelOf(box)} in ${labelOf(cluster)}`).toBeGreaterThanOrEqual(50)
            }
        }
    })
})
