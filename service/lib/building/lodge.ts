import { HOME_HREF } from "../constants"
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
export const LODGE_READY_ATTRIBUTE = "data-lodge-ready"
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

/** Inline script for `<head>`: decides with lodgeViewOnLoad before hydration and before the first paint. */
export const lodgeBootScript = `(function () {
    var lodgeViewOnLoad = ${lodgeViewOnLoad.toString()};
    var entered = false;
    try {
        entered = sessionStorage.getItem(${JSON.stringify(LODGE_ENTERED_KEY)}) === ${JSON.stringify(LODGE_ENTERED_VALUE)};
    } catch {
        // Storage may be blocked; the visit then counts as not entered.
    }
    var view = lodgeViewOnLoad(location.pathname, ${JSON.stringify(HOME_HREF)}, entered);
    var root = document.documentElement;
    if (view.outside) {
        root.setAttribute(${JSON.stringify(LODGE_ATTRIBUTE)}, ${JSON.stringify(LODGE_OUTSIDE)});
        document.addEventListener("click", function (event) {
            if (root.hasAttribute(${JSON.stringify(LODGE_READY_ATTRIBUTE)})) return;
            var target = event.target;
            if (!target || !target.closest || !target.closest(${JSON.stringify(LODGE_ENTRANCE_SELECTOR)})) return;
            root.removeAttribute(${JSON.stringify(LODGE_ATTRIBUTE)});
            try {
                sessionStorage.setItem(${JSON.stringify(LODGE_ENTERED_KEY)}, ${JSON.stringify(LODGE_ENTERED_VALUE)});
            } catch {
                // Storage may be blocked; the mark is only a convenience.
            }
        }, true);
    }
    if (view.markEntered) {
        try {
            sessionStorage.setItem(${JSON.stringify(LODGE_ENTERED_KEY)}, ${JSON.stringify(LODGE_ENTERED_VALUE)});
        } catch {
            // Storage may be blocked; the mark is only a convenience.
        }
    }
})();`
