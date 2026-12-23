import { HOME_HREF } from "../constants"
import {
    PREFERS_REDUCED_MOTION_QUERY,
    VIEW_KEY,
    VISIT_START_KEY,
    WALK_ATTRIBUTE,
    WALK_LAYER_SELECTOR,
    WALK_ON,
    walkViewOnLoad,
} from "../walk/view"
import { LODGE_ATTRIBUTE, LODGE_OUTSIDE } from "./lodge-attribute"

export { LODGE_ATTRIBUTE, LODGE_OUTSIDE }

/**
 * The first screen of Home (the lodge seen from outside) is shown only while <html> carries
 * data-lodge="outside". A script that runs before the first paint (lodgeBootScript) sets it:
 *   - the URL is Home and this visit (sessionStorage) has not entered the lodge yet -> outside
 *   - any other page -> the visit is marked as entered, so that coming back to Home starts inside
 * Without JavaScript the attribute is never set, so the info center is what is read.
 */
export const LODGE_ENTERED_KEY = "onclimb-lodge-entered"
export const LODGE_ENTERED_VALUE = "1"
// Set on <html> by LodgeEntrance once React runs it. Until then, lodgeBootScript lets a press on the layer
// enter at once (no motion), so that a visitor whose scripts fail to load is not kept outside.
// A document loaded on another page has it from lodgeBootScript: only React can bring Home there.
export const LODGE_READY_ATTRIBUTE = "data-lodge-ready"
// Set by a press on the first screen before React runs, for a visitor of the walk: React then focuses the walk.
export const LODGE_PRESSED_ATTRIBUTE = "data-lodge-pressed"
export const LODGE_ENTRANCE_SELECTOR = '[data-part="lodge-entrance"]'
// The id of the heading of the info center: the focus moves here when the lodge is entered.
export const LODGE_HEADING_ID = "lodge-heading"

/**
 * Serialized into lodgeBootScript, so this function must only use its
 * parameters and literals rather than module-scope values.
 */
export function lodgeViewOnLoad(
    path: string,
    homePath: string,
    entered: boolean
): { outside: boolean; markEntered: boolean } {
    const home = path === homePath
    return { outside: home && !entered, markEntered: !home }
}

/**
 * Inline script for `<head>`: decides with lodgeViewOnLoad and walkViewOnLoad before hydration and before the
 * first paint.
 */
export const lodgeBootScript = `(function () {
    var lodgeViewOnLoad = ${lodgeViewOnLoad.toString()};
    var entered = false;
    try {
        entered = sessionStorage.getItem(${JSON.stringify(LODGE_ENTERED_KEY)}) === ${JSON.stringify(LODGE_ENTERED_VALUE)};
    } catch {
        // Storage may be blocked; the visit then counts as not entered.
    }
    var view = lodgeViewOnLoad(location.pathname, ${JSON.stringify(HOME_HREF)}, entered);
    var walkViewOnLoad = ${walkViewOnLoad.toString()};
    var startedHome = location.pathname === ${JSON.stringify(HOME_HREF)};
    try {
        var start = sessionStorage.getItem(${JSON.stringify(VISIT_START_KEY)});
        if (start === null) sessionStorage.setItem(${JSON.stringify(VISIT_START_KEY)}, startedHome ? "home" : "other");
        else startedHome = start === "home";
    } catch {
        // Storage may be blocked; the page of this load then stands for the start of the visit.
    }
    var chosen = null;
    try {
        chosen = localStorage.getItem(${JSON.stringify(VIEW_KEY)});
    } catch {
        // Storage may be blocked; nothing counts as chosen.
    }
    var reducedMotion = Boolean(window.matchMedia && window.matchMedia(${JSON.stringify(PREFERS_REDUCED_MOTION_QUERY)}).matches);
    var walk = walkViewOnLoad(chosen, reducedMotion, Boolean(window.WebGL2RenderingContext), startedHome) === "walk";
    var root = document.documentElement;
    if (view.outside) root.setAttribute(${JSON.stringify(LODGE_ATTRIBUTE)}, ${JSON.stringify(LODGE_OUTSIDE)});
    if (walk) root.setAttribute(${JSON.stringify(WALK_ATTRIBUTE)}, ${JSON.stringify(WALK_ON)});
    if (view.outside || walk) {
        document.addEventListener("click", function (event) {
            if (root.hasAttribute(${JSON.stringify(LODGE_READY_ATTRIBUTE)})) return;
            var target = event.target;
            if (!target || !target.closest) return;
            // Without React the walk cannot be drawn: 「攻略本」 leads to the info center.
            if (target.closest(${JSON.stringify(`${WALK_LAYER_SELECTOR} button`)})) {
                root.removeAttribute(${JSON.stringify(WALK_ATTRIBUTE)});
                return;
            }
            if (!target.closest(${JSON.stringify(LODGE_ENTRANCE_SELECTOR)})) return;
            root.removeAttribute(${JSON.stringify(LODGE_ATTRIBUTE)});
            // The walk stays on: React may still come, and 「攻略本」 is there if it does not.
            if (root.hasAttribute(${JSON.stringify(WALK_ATTRIBUTE)})) root.setAttribute(${JSON.stringify(LODGE_PRESSED_ATTRIBUTE)}, "");
            try {
                sessionStorage.setItem(${JSON.stringify(LODGE_ENTERED_KEY)}, ${JSON.stringify(LODGE_ENTERED_VALUE)});
            } catch {
                // Storage may be blocked; the mark is only a convenience.
            }
        }, true);
    }
    if (view.markEntered) {
        // Home of this document can only be put on screen by React, so it counts as running already.
        root.setAttribute(${JSON.stringify(LODGE_READY_ATTRIBUTE)}, "");
        try {
            sessionStorage.setItem(${JSON.stringify(LODGE_ENTERED_KEY)}, ${JSON.stringify(LODGE_ENTERED_VALUE)});
        } catch {
            // Storage may be blocked; the mark is only a convenience.
        }
    }
})();`
