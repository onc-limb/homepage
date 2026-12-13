import { M_PLUS_1, M_PLUS_1_Code } from "next/font/google"

// Design system fonts (docs/design-system.md §3). Their variables must sit on
// the root element so --ds-font / --ds-font-prose, declared on :root, can resolve them.
// Both documents that render <html> (app/layout.tsx and app/global-error.tsx) use this.
const mPlus1Code = M_PLUS_1_Code({
    subsets: ["latin"],
    variable: "--font-m-plus-1-code",
    weight: ["400", "700"],
})
const mPlus1 = M_PLUS_1({
    subsets: ["latin"],
    variable: "--font-m-plus-1",
    weight: ["400", "700"],
})

/** Class names that define the design system font variables. Put them on <html>. */
export const DS_FONT_VARIABLES = `${mPlus1Code.variable} ${mPlus1.variable}`
