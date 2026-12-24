import type { Config } from "tailwindcss"
import plugin from "tailwindcss/plugin"

import { LODGE_ATTRIBUTE, LODGE_OUTSIDE } from "./lib/building/lodge-attribute"
import { WALK_ATTRIBUTE, WALK_ON } from "./lib/walk/view"

/**
 * The only Tailwind config. `darkMode: ["selector", '[data-theme="dark"]']` lets
 * the `dark:` variants follow the same data attribute the theme toggle sets.
 */
// Width of one floor map; the map column of the two-column layout uses the same value.
const MAP_WIDTH = "762px"

const config: Config = {
    darkMode: ["selector", '[data-theme="dark"]'],
    content: [
        "./pages/**/*.{ts,tsx}",
        "./components/**/*.{ts,tsx}",
        "./app/**/*.{ts,tsx}",
        "./src/**/*.{ts,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                ds: {
                    "bg": "var(--ds-bg)",
                    "surface": "var(--ds-surface)",
                    "fg": "var(--ds-fg)",
                    "fg-muted": "var(--ds-fg-muted)",
                    "border": "var(--ds-border)",
                    "border-strong": "var(--ds-border-strong)",
                    "accent": "var(--ds-accent)",
                    "on-accent": "var(--ds-on-accent)",
                    "prompt": "var(--ds-prompt)",
                    "link": "var(--ds-link)",
                    "map-wood": "var(--ds-map-wood)",
                    "map-wood-joint": "var(--ds-map-wood-joint)",
                    "map-wood-wall": "var(--ds-map-wood-wall)",
                    "map-wood-shade": "var(--ds-map-wood-shade)",
                    "map-stone": "var(--ds-map-stone)",
                    "map-stone-joint": "var(--ds-map-stone-joint)",
                    "map-stone-wall": "var(--ds-map-stone-wall)",
                    "map-stone-shade": "var(--ds-map-stone-shade)",
                    "map-deck": "var(--ds-map-deck)",
                    "map-deck-joint": "var(--ds-map-deck-joint)",
                    "map-corridor": "var(--ds-map-corridor)",
                    "map-lit": "var(--ds-map-lit)",
                    "map-slab": "var(--ds-map-slab)",
                    "map-tree-1": "var(--ds-map-tree-1)",
                    "map-tree-2": "var(--ds-map-tree-2)",
                    "map-trunk": "var(--ds-map-trunk)",
                    "map-hill": "var(--ds-map-hill)",
                    "map-rug": "var(--ds-map-rug)",
                    "map-cream": "var(--ds-map-cream)",
                    "map-sofa": "var(--ds-map-sofa)",
                    "map-cushion": "var(--ds-map-cushion)",
                    "map-fire": "var(--ds-map-fire)",
                    "map-skin": "var(--ds-map-skin)",
                },
            },
            // Design system namespace (docs/design-system.md §3). Values live in
            // app/globals.css as --ds-* custom properties.
            fontFamily: {
                ds: "var(--ds-font)",
                "ds-prose": "var(--ds-font-prose)",
            },
            fontSize: {
                "ds-sm": "var(--ds-text-sm)",
                "ds-base": "var(--ds-text-base)",
                "ds-lg": "var(--ds-text-lg)",
                "ds-xl": "var(--ds-text-xl)",
            },
            lineHeight: {
                ds: "var(--ds-leading)",
                "ds-prose": "var(--ds-leading-prose)",
            },
            spacing: {
                "ds-1": "var(--ds-space-1)",
                "ds-2": "var(--ds-space-2)",
                "ds-3": "var(--ds-space-3)",
                "ds-4": "var(--ds-space-4)",
                "ds-5": "var(--ds-space-5)",
                // 40px page gutter built from existing tokens (24px + 16px).
                "ds-page-gutter": "calc(var(--ds-space-4) + var(--ds-space-3))",
            },
            maxWidth: {
                "ds-page": "var(--ds-page-max)",
                "ds-measure": "var(--ds-measure)",
                "ds-map": MAP_WIDTH,
                "ds-map-small": "358px",
                // LodgeExterior frame widths: up to the mock's size (Maze.dc.html SW: 1000 wide, 358 narrow), and
                // small enough that the first screen, which does not scroll, keeps its title and line on a low
                // screen. 8rem covers the padding, the two gaps, the title and the line; 780 and 400 are the heights.
                "ds-lodge": "min(1000px, calc((100svh - 8rem) * 1000 / 780))",
                "ds-lodge-narrow": "min(358px, calc((100svh - 8rem) * 358 / 400))",
            },
            // The first screen of Home lies over everything, the sticky header (z-50) included; the walk of
            // Home lies between the two.
            zIndex: {
                "ds-walk": "55",
                "ds-lodge": "60",
            },
            gridTemplateColumns: {
                "ds-kv": "max-content minmax(0, 1fr)",
                // LogList row: date, identifier, title.
                "ds-log": "7.5em 11em minmax(0, 1fr)",
                // Info center and floor pages from xl: the map column as wide as the map, then the guide PC.
                "ds-map-guide": `${MAP_WIDTH} minmax(0, 1fr)`,
            },
            // Door sizes (150x210 desktop, 104x150 narrow) and frame widths.
            width: {
                "ds-door": "150px",
                "ds-door-narrow": "104px",
            },
            height: {
                "ds-door": "210px",
                "ds-door-narrow": "150px",
                // FloorGuide roof: the gable above the floor list (Maze.dc.html).
                "ds-roof": "34px",
            },
            borderWidth: {
                "ds-door": "3px",
                "ds-door-lg": "6px",
            },
        },
    },
    plugins: [
        // The layers of Home show only while <html> carries their attribute:
        // lodge-outside: the first screen (data-lodge="outside"), walk-on: the walk (data-walk="on").
        plugin(({ addVariant }) => {
            addVariant("lodge-outside", `html[${LODGE_ATTRIBUTE}="${LODGE_OUTSIDE}"] &`)
            addVariant("walk-on", `html[${WALK_ATTRIBUTE}="${WALK_ON}"] &`)
        }),
    ],
}
export default config
