import type { FloorMaterial } from "@/lib/building/floors"

// Shared by FloorGuide and PeekBand so both guides fill the floors and draw the roof the same way.

// Unpressed fills by material; the pressed floor shows the surface fill instead.
export const UNPRESSED_FILLS: Record<FloorMaterial, string> = {
    wood: "bg-ds-bg",
    stone: "bg-ds-map-stone",
    deck: "bg-ds-bg",
}

// The roof gable's size and fill; each guide clips it with TRIANGLE_CLIP (surface-styles).
export const ROOF_FILL = "h-ds-roof bg-ds-map-wood-wall"
