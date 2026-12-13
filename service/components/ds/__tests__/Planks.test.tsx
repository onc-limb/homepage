// @vitest-environment jsdom
import fs from "node:fs"
import path from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { parseValueTokens, readSpec } from "@/lib/__tests__/design-system-spec"

import { DoorButton } from "../DoorButton"
import { Planks } from "../Planks"
import { render } from "./render"

/**
 * Planks contract tests.
 *
 * Plan: DoorButton の中にあった Planks を共有の部品に切り出し、DoorButton と FloorMap の両方が使う。
 *   木（既定）・石・テラスの 3 種類を持ち、目地の色だけが素材で変わる。CSS のグラデーションは使わない。
 *
 * PR #383 レビュー 10（DOM が重い）を受けて、目地は 1 本ごとの span ではなく SVG の pattern で描く
 * （仕様書 §4「SVG の pattern など」）。Planks 1 つの要素の数は目地の本数によらず一定で、
 * 見た目は前と同じ: 間隔は --ds-space-4（24px）ごと、目地は各間隔の右端の 2px、色は素材の joint トークン。
 * 模様の id は 1 ページに Planks がいくつ並んでも重ならない。
 *
 * Reference: order.md 作るもの「板の目地」, Issue #339, goal g052 AC-1
 */

const JOINTS = {
    wood: "fill-ds-map-wood-joint",
    stone: "fill-ds-map-stone-joint",
    deck: "fill-ds-map-deck-joint",
} as const

const MATERIALS = Object.keys(JOINTS) as Array<keyof typeof JOINTS>

// The width of one board: the value of --ds-space-4 in the spec (the old joints were w-ds-4 each).
const PITCH = (() => {
    const token = parseValueTokens(readSpec()).find((t) => t.name === "--ds-space-4")
    expect(token, "--ds-space-4 in the spec").toBeDefined()
    expect(token!.value).toMatch(/^\d+px$/)
    return Number.parseFloat(token!.value)
})()
// The old joints were border-r-2.
const JOINT_WIDTH = 2

const withClass = (root: Element, cls: string): Element[] =>
    Array.from(root.querySelectorAll("*")).filter((el) => el.classList.contains(cls))

/** The single svg Planks draws. */
function planksSvg(root: Element): SVGSVGElement {
    expect(root.children, "Planks draws one root element").toHaveLength(1)
    const svg = root.firstElementChild!
    expect(svg.tagName.toLowerCase(), "the root is an svg").toBe("svg")
    return svg as SVGSVGElement
}

const elementCount = (root: Element) => root.querySelectorAll("*").length

const urlId = (fill: string | null): string | undefined => fill?.match(/^url\(#(.+)\)$/)?.[1]

/** The rect that paints the surface with the pattern of the same svg. */
function paintedRect(svg: Element): Element {
    const patterns = Array.from(svg.querySelectorAll("pattern"))
    expect(patterns, "one pattern").toHaveLength(1)
    const id = patterns[0].getAttribute("id")
    expect(id, "pattern id").toBeTruthy()
    const painted = Array.from(svg.querySelectorAll("rect")).filter((rect) => urlId(rect.getAttribute("fill")) === id)
    expect(painted, "one rect filled with the pattern of this svg").toHaveLength(1)
    return painted[0]
}

describe("Planks", () => {
    it("draws wood planks by default as one svg hidden from assistive technology, with no text", () => {
        const root = render(<Planks />)
        const svg = planksSvg(root)
        expect(svg.getAttribute("aria-hidden")).toBe("true")
        expect(withClass(root, JOINTS.wood), "one wood joint shape").toHaveLength(1)
        expect(root.textContent).toBe("")
    })

    it("covers the whole surface it is placed in, like the old clipped span", () => {
        const svg = planksSvg(render(<Planks />))
        for (const cls of ["absolute", "h-full", "w-full"]) {
            expect(svg.classList.contains(cls), cls).toBe(true)
        }
        const painted = paintedRect(svg)
        expect(painted.getAttribute("width")).toBe("100%")
        expect(painted.getAttribute("height")).toBe("100%")
    })

    it.each(MATERIALS)("draws the %s planks with a fixed number of elements and no spans", (material) => {
        const root = render(<Planks material={material} />)
        planksSvg(root)
        expect(root.querySelectorAll("span"), "no span per joint").toHaveLength(0)
        expect(elementCount(root), "elements of one Planks").toBeLessThanOrEqual(5)
        expect(elementCount(root), "same count as the wood planks").toBe(elementCount(render(<Planks />)))
    })

    it("takes no joint count: the same planks cover a wider surface", () => {
        const source = fs.readFileSync(path.resolve(__dirname, "../Planks.tsx"), "utf-8")
        expect(source, "no count prop").not.toMatch(/\bcount\??\s*[:=]/)
        expect(source, "no joint count").not.toMatch(/PLANK_COUNT|Array\.from/)
    })

    it.each(MATERIALS)("repeats a %s joint every --ds-space-4 at the right edge of each board, 2px wide", (material) => {
        const svg = planksSvg(render(<Planks material={material} />))
        const pattern = svg.querySelector("pattern")!
        expect(pattern.getAttribute("patternUnits"), "pattern in pixels of the surface").toBe("userSpaceOnUse")
        expect(Number(pattern.getAttribute("width")), "board width").toBe(PITCH)

        const joints = withClass(pattern, JOINTS[material])
        expect(joints, "one joint shape in the pattern").toHaveLength(1)
        const joint = joints[0]
        expect(joint.tagName.toLowerCase()).toBe("rect")
        expect(Number(joint.getAttribute("x")), "at the right edge").toBe(PITCH - JOINT_WIDTH)
        expect(Number(joint.getAttribute("width")), "joint width").toBe(JOINT_WIDTH)
        const height = joint.getAttribute("height")
        expect(
            height === "100%" || Number(height) === Number(pattern.getAttribute("height")),
            `the joint runs the full height of the tile (height=${height})`
        ).toBe(true)
        expect(Number(joint.getAttribute("y") ?? 0), "from the top").toBe(0)
    })

    it.each(MATERIALS)("draws the %s joints in their own joint color only", (material) => {
        const root = render(<Planks material={material} />)
        expect(withClass(root, JOINTS[material]), `${material} joints`).toHaveLength(1)
        for (const other of MATERIALS.filter((m) => m !== material)) {
            expect(withClass(root, JOINTS[other]), `no ${other} joints`).toHaveLength(0)
        }
        // The color comes from the ds token class only, not from a value written in the markup.
        expect(root.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/)
        for (const el of Array.from(root.querySelectorAll("*"))) {
            const fill = el.getAttribute("fill")
            if (fill !== null) expect(fill, "fill is only the pattern reference").toMatch(/^url\(#.+\)$/)
        }
    })

    it.each(MATERIALS)("draws the %s planks without CSS gradients", (material) => {
        const html = renderToStaticMarkup(<Planks material={material} />)
        expect(html).not.toMatch(/gradient/i)
    })

    it("lets each of two planks on one page paint with its own pattern", () => {
        const root = render(
            <div>
                <Planks />
                <Planks material="deck" />
            </div>
        )
        const svgs = Array.from(root.querySelectorAll("svg"))
        expect(svgs).toHaveLength(2)
        const ids = svgs.map((svg) => {
            const id = urlId(paintedRect(svg).getAttribute("fill"))
            expect(svg.querySelector("pattern")!.getAttribute("id"), "refers to the pattern in the same svg").toBe(id)
            return id
        })
        expect(ids[0]).not.toBe(ids[1])
    })

    it("keeps the pattern ids unique when two wood doors are on one page", () => {
        const root = render(
            <div>
                <DoorButton primary>Contact</DoorButton>
                <DoorButton>開く</DoorButton>
            </div>
        )
        const ids = Array.from(root.querySelectorAll("pattern")).map((p) => p.getAttribute("id"))
        expect(ids, "one pattern per door").toHaveLength(2)
        for (const id of ids) {
            expect(id).toBeTruthy()
            expect(root.querySelectorAll(`[id="${id}"]`), `id ${id} appears once`).toHaveLength(1)
        }
    })

    // 描き方を 2 つ作らない（order.md）: DoorButton・FloorMap・LodgeExterior は同じ Planks を import し、本数を渡さない
    it.each(["DoorButton.tsx", "FloorMap.tsx", "LodgeExterior.tsx"])(
        "%s draws its planks with the shared Planks",
        (file) => {
            const source = fs.readFileSync(path.resolve(__dirname, "..", file), "utf-8")
            expect(source).toMatch(
                /import\s*\{[^}]*\bPlanks\b[^}]*\}\s*from\s*["']\.\/Planks["']/
            )
            expect(source, "no local Planks definition").not.toMatch(
                /function\s+Planks\b|const\s+Planks\b/
            )
            expect(source, "no local plank count").not.toMatch(/PLANK_COUNT|BOARD_COUNT/)
            expect(source, "no joint count passed to Planks").not.toMatch(/<Planks\b[^>]*\bcount=/)
        }
    )
})
