/** One entry of a CSS `transition` list, with the times in milliseconds. */
export type TransitionPart = {
    property: string
    durationMs: number
    delayMs: number
    /** The timing function, numbers normalised (`cubic-bezier(.5,0,.3,1)` -> `cubic-bezier(0.5,0,0.3,1)`); null for the default `ease`. */
    easing: string | null
}

const TIME = /^(-?[\d.]+)(ms|s)$/
const toMs = (time: string): number => {
    const match = time.match(TIME)!
    return Math.round(Number(match[1]) * (match[2] === "s" ? 1000 : 1))
}

function normaliseEasing(easing: string): string | null {
    if (easing === "ease") return null
    const fn = easing.match(/^([a-z-]+)\(([^)]*)\)$/)
    if (!fn) return easing
    const args = fn[2].split(",").map((arg) => {
        const trimmed = arg.trim()
        return /^-?[\d.]+$/.test(trimmed) ? String(Number(trimmed)) : trimmed
    })
    return `${fn[1]}(${args.join(",")})`
}

/**
 * Splits a CSS `transition` value into its entries (commas inside `cubic-bezier(...)` are not separators).
 * The first time is the duration and the second the delay, as in the shorthand.
 */
export function parseTransition(transition: string): TransitionPart[] {
    return transition
        .split(/,(?![^(]*\))/)
        .map((part) => part.trim())
        .filter((part) => part !== "")
        .map((part) => {
            const tokens = part.match(/[a-z-]+\([^)]*\)|\S+/gi) ?? []
            const times = tokens.filter((token) => TIME.test(token))
            const rest = tokens.filter((token) => !TIME.test(token))
            const [property, ...easing] = rest
            return {
                property,
                durationMs: times[0] === undefined ? 0 : toMs(times[0]),
                delayMs: times[1] === undefined ? 0 : toMs(times[1]),
                easing: easing.length === 0 ? null : normaliseEasing(easing.join(" ")),
            }
        })
}
