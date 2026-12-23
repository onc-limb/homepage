import { describe, expect, it } from "vitest"

import { VIEW_KEY, walkViewOnLoad } from "@/lib/walk/view"

/** どちらを出すかの決まりの contract tests. Reference: order.md AC-1, Issue #416 */

const BOTH = [false, true]
const ENVIRONMENTS = BOTH.flatMap((reducedMotion) =>
    BOTH.flatMap((webgl2) => BOTH.map((startedHome) => ({ reducedMotion, webgl2, startedHome })))
)

describe("walkViewOnLoad()", () => {
    it.each(ENVIRONMENTS)(
        "keeps the choice of the visitor with reduced motion $reducedMotion, WebGL2 $webgl2, started on Home $startedHome",
        ({ reducedMotion, webgl2, startedHome }) => {
            expect(walkViewOnLoad("walk", reducedMotion, webgl2, startedHome)).toBe("walk")
            expect(walkViewOnLoad("guide", reducedMotion, webgl2, startedHome)).toBe("guide")
        }
    )

    describe.each([null, "", "WALK", "3d"])("without a known choice (%j)", (chosen) => {
        it.each(ENVIRONMENTS)(
            "decides with reduced motion $reducedMotion, WebGL2 $webgl2, started on Home $startedHome",
            ({ reducedMotion, webgl2, startedHome }) => {
                const walks = !reducedMotion && webgl2 && startedHome
                expect(walkViewOnLoad(chosen, reducedMotion, webgl2, startedHome)).toBe(walks ? "walk" : "guide")
            }
        )
    })

    it("is kept under the key that the next visits read", () => {
        expect(VIEW_KEY).toBe("onclimb-view")
    })
})
