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
    if (view.outside) document.documentElement.setAttribute(${JSON.stringify(LODGE_ATTRIBUTE)}, ${JSON.stringify(LODGE_OUTSIDE)});
    if (view.markEntered) {
        try {
            sessionStorage.setItem(${JSON.stringify(LODGE_ENTERED_KEY)}, ${JSON.stringify(LODGE_ENTERED_VALUE)});
        } catch {
            // Storage may be blocked; the mark is only a convenience.
        }
    }
})();`
