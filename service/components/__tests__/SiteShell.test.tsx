// @vitest-environment jsdom
import * as React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { precedes, render } from "../ds/__tests__/render"
import SiteShell from "../SiteShell"

const navigation = vi.hoisted(() => ({ usePathname: vi.fn<() => string | null>() }))
vi.mock("next/navigation", () => ({ usePathname: navigation.usePathname }))

vi.mock("@/components/header", () => ({ default: () => <header data-testid="site-header" /> }))
vi.mock("@/components/footer", () => ({ default: () => <footer data-testid="site-footer" /> }))

function renderShellAt(pathname: string): HTMLElement {
    navigation.usePathname.mockReturnValue(pathname)
    return render(
        <SiteShell>
            <main data-testid="page-body">body</main>
        </SiteShell>
    )
}

beforeEach(() => {
    navigation.usePathname.mockReset()
})

describe("SiteShell", () => {
    it.each(["/", "/1f/profile", "/studio", "/studio/anything"])(
        "wraps the page at %s in the header and the footer, in this order",
        (pathname) => {
            const root = renderShellAt(pathname)
            const header = root.querySelectorAll('[data-testid="site-header"]')
            const body = root.querySelectorAll('[data-testid="page-body"]')
            const footer = root.querySelectorAll('[data-testid="site-footer"]')
            expect(header).toHaveLength(1)
            expect(body).toHaveLength(1)
            expect(footer).toHaveLength(1)
            expect(precedes(header[0], body[0])).toBe(true)
            expect(precedes(body[0], footer[0])).toBe(true)
        }
    )
})
