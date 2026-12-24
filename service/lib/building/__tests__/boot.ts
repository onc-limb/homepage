import { LODGE_ATTRIBUTE, LODGE_PRESSED_ATTRIBUTE, LODGE_READY_ATTRIBUTE, lodgeBootScript } from "@/lib/building/lodge"
import { WALK_ATTRIBUTE } from "@/lib/walk/view"

let listeners: Parameters<typeof document.addEventListener>[] = []

/** Drops what a document held: the attributes of <html> and the listeners of the head script. */
export function closePage() {
    // A listener left from an earlier boot would answer a press that the boot under test does not listen to.
    listeners.forEach((args) => document.removeEventListener(...args))
    listeners = []
    const attributes = [LODGE_ATTRIBUTE, LODGE_PRESSED_ATTRIBUTE, LODGE_READY_ATTRIBUTE, WALK_ATTRIBUTE]
    attributes.forEach((name) => document.documentElement.removeAttribute(name))
    document.documentElement.style.overflow = ""
}

/** Loads the document of `path`: only the storages stay from the one before. */
export function openPage(path: string) {
    closePage()
    window.history.replaceState(null, "", path)
    const { addEventListener } = document
    document.addEventListener = (...args: Parameters<typeof addEventListener>) => {
        listeners.push(args)
        addEventListener.apply(document, args)
    }
    try {
        new Function(lodgeBootScript)()
    } finally {
        document.addEventListener = addEventListener
    }
}

/** The two settings of the browser that the choice of the view depends on. */
export function browserWith({ reducedMotion = false, webgl2 = true }: { reducedMotion?: boolean; webgl2?: boolean }) {
    return {
        matchMedia: (query: string) =>
            Object.assign(new EventTarget(), { matches: reducedMotion && query === "(prefers-reduced-motion: reduce)" }),
        WebGL2RenderingContext: webgl2 ? class {} : undefined,
    }
}
