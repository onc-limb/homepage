// Which of the walk (RPG view) and the guidebook Home shows. This module imports nothing, because
// tailwind.config.ts reads it: the CSS build loads the config without the "@/" alias.

// The attribute on <html> that shows the walk. It is the one source of truth.
export const WALK_ATTRIBUTE = "data-walk"
export const WALK_ON = "on"
export const WALK_LAYER_SELECTOR = '[data-part="walk-layer"]'
// localStorage: what the visitor chose by switching.
export const VIEW_KEY = "onclimb-view"
// sessionStorage: whether this visit started on Home.
export const VISIT_START_KEY = "onclimb-visit-start"
export const PREFERS_REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

export type WalkView = "walk" | "guide"

/**
 * Serialized into lodgeBootScript, so this function must only use its
 * parameters and literals rather than module-scope values.
 */
export function walkViewOnLoad(
    chosen: string | null,
    reducedMotion: boolean,
    webgl2: boolean,
    startedHome: boolean
): WalkView {
    if (chosen === "walk" || chosen === "guide") return chosen
    if (reducedMotion || !webgl2) return "guide"
    return startedHome ? "walk" : "guide"
}
