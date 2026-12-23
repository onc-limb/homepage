// @vitest-environment jsdom
import fs from "node:fs"
import path from "node:path"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { elementWithText, guidePcs, precedes, withoutGuidePcAndMaps } from "@/components/ds/__tests__/render"
import type { Entry } from "@/lib/building/entries"
import { FLOORS, findFloor, findGroup, type FloorId, type GroupSlug } from "@/lib/building/floors"
import { layoutFloor } from "@/lib/building/layout"
import { SOCIAL_LINKS } from "@/lib/constants"
import { categoryOrder } from "@/lib/skills-meta"

vi.hoisted(() => {
    // SITE_URL is evaluated when @/lib/seo is imported, so pin the default origin first.
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined)
})

const mocks = vi.hoisted(() => ({ getEntries: vi.fn() }))
vi.mock("@/lib/building/entries", () => ({ getEntries: mocks.getEntries }))

// next/link -> plain anchor so href assertions work under a static render.
vi.mock("next/link", () => ({
    default: ({ children, ...props }: React.ComponentProps<"a">) => <a {...props}>{children}</a>,
}))

import TopPage, * as pageModule from "@/app/page"

/**
 * Home contract tests (/).
 *
 * From the top: the h1 "onclimb 山荘", then the small primary Contact door with
 * one sentence beside it, then the info center (the floor guide, the map of
 * all five floors and the guide PC after the map). The floor layouts, the guide
 * data and the searches are built on the server from getEntries().
 * Outside the guide PC and the maps nothing else is shown: no prose under the
 * heading, no `$ command` line, no other links. Without JavaScript the HTML
 * already holds the 1F map with its room names and the 1F guide.
 *
 * renewal 20 (order.md 守ること): the three checks on links and text are kept as
 * rules for what lies outside the guide PC (and the maps), because the PC adds
 * its own Contact, destination and `$ docent` lines.
 */

const ORIGIN_ROOT = "https://onc-limb.com/"
const DESCRIPTION =
    "ソフトウェアアーキテクトの視点で、設計から実装・運用まで担うフルスタックエンジニア onclimb のポートフォリオ。"
const TITLE = "onclimb 山荘"
const CONTACT_NOTE = "お仕事のご相談、技術的なご相談・壁打ちを受け付けています"
const WALK_DOOR = "山荘を歩く"
const GUIDE = '[role="group"][aria-label="階"]'

function entry(floor: FloorId, group: GroupSlug | null, room: string | null, index: number): Entry {
    return {
        path: `~/${floor}/${group ?? "rooftop"}/${room ?? "link"}/${index}.md`,
        floor,
        group,
        room,
        title: `${room ?? "link"} ${index}`,
        excerpt: "",
        href: `/${floor}`,
        tags: [],
    }
}

const ENTRIES: Entry[] = [
    entry("b1", "studies", categoryOrder[1], 0),
    // The walk puts the profile papers on its desk and shelves by the file names that getEntries makes
    { ...entry("1f", "profile", "profile", 0), path: "~/1f/profile/README.md" },
    { ...entry("1f", "profile", "profile", 1), path: "~/1f/profile/interests/1.md" },
    entry("1f", "contact", "contact", 0),
    entry("2f", "histories", "histories", 0),
    entry("2f", "skills", categoryOrder[0], 0),
    entry("3f", "portfolios", "portfolios", 0),
    // The rooftop paper is shaped as getEntries makes it from SOCIAL_LINKS (the guide reads its description)
    { ...entry("rf", null, null, 0), path: "~/rf/github.url", title: SOCIAL_LINKS[0].name, href: SOCIAL_LINKS[0].url },
]

async function renderMain(): Promise<HTMLElement> {
    const html = renderToStaticMarkup(await TopPage())
    const doc = new DOMParser().parseFromString(html, "text/html")
    const main = doc.querySelector("main")
    expect(main).not.toBeNull()
    return main as HTMLElement
}

/** The Contact door outside the guide PC (the PC has its own Contact at the end of its destinations). */
function contactLink(main: HTMLElement): HTMLAnchorElement {
    const pcs = guidePcs(main)
    const links = Array.from(main.querySelectorAll("a")).filter(
        (a) => a.textContent === "Contact" && !pcs.some((pc) => pc.contains(a))
    )
    expect(links).toHaveLength(1)
    return links[0]
}

function guidePc(main: HTMLElement): HTMLElement {
    const pcs = guidePcs(main)
    expect(pcs, "one guide PC").toHaveLength(1)
    return pcs[0]
}

function currentMap(main: HTMLElement): HTMLElement {
    const maps = Array.from(main.querySelectorAll<HTMLElement>('[data-floor-layer][data-current="true"]'))
        .map((layer) => layer.querySelector<HTMLElement>("[data-floor][data-material]"))
        .filter((map): map is HTMLElement => map !== null)
    expect(maps, "one current map").toHaveLength(1)
    return maps[0]
}

beforeEach(() => {
    mocks.getEntries.mockReset()
    mocks.getEntries.mockResolvedValue(ENTRIES)
})

afterAll(() => {
    vi.unstubAllEnvs()
})

describe("home heading", () => {
    it("has exactly one h1 reading the lodge name", async () => {
        const main = await renderMain()
        const headings = main.querySelectorAll("h1")

        expect(headings).toHaveLength(1)
        expect(headings[0].textContent).toBe(TITLE)
    })
})

describe("home Contact door", () => {
    it("is a small primary door linking to the contact group's href", async () => {
        const main = await renderMain()
        const link = contactLink(main)

        expect(link.getAttribute("href")).toBe(findGroup("contact").url)
        expect(link.getAttribute("data-primary")).toBe("true")
    })

    it("has the contact sentence beside it, in the same parent element", async () => {
        const main = await renderMain()
        const link = contactLink(main)
        const note = elementWithText(main, CONTACT_NOTE)

        expect(note).toBeDefined()
        expect(note?.parentElement).toBe(link.parentElement)
    })
})

describe("home info center", () => {
    it("builds the floor layouts on the server from the entries", async () => {
        await renderMain()

        expect(mocks.getEntries).toHaveBeenCalled()
    })

    it("has replaced the per-floor links with the floor guide and the map of every floor, outside the guide PC", async () => {
        const main = await renderMain()
        const floorUrls = FLOORS.map((floor) => floor.url)
        const outside = withoutGuidePcAndMaps(main)

        expect(main.querySelector(GUIDE), "floor guide").not.toBeNull()
        expect(main.querySelectorAll("[data-floor-layer]").length).toBeGreaterThan(0)
        expect(
            Array.from(outside.querySelectorAll("a")).filter((a) => floorUrls.includes(a.getAttribute("href") ?? ""))
        ).toEqual([])
    })

    it("has no links other than Contact outside the guide PC", async () => {
        const main = await renderMain()
        const links = Array.from(withoutGuidePcAndMaps(main).querySelectorAll("a"))

        expect(links).toHaveLength(1)
        expect(links[0].textContent).toBe("Contact")
    })

    it("draws the map of each floor once (no second set of maps for narrow screens)", async () => {
        const main = await renderMain()
        const maps = Array.from(main.querySelectorAll<HTMLElement>("[data-floor-layer] [data-floor][data-material]"))

        expect(maps.map((map) => map.getAttribute("data-floor"))).toEqual(FLOORS.map((floor) => floor.id))
    })

    it("places the guide PC after the map, with the 1F guide in the HTML", async () => {
        const main = await renderMain()
        const pc = guidePc(main)
        const floor = findFloor("1f")

        expect(precedes(currentMap(main), pc), "map before the PC").toBe(true)
        expect(pc.textContent).toContain("$ docent")
        expect(pc.textContent).toContain(`ここは ${floor.label}「${floor.name}」です。${floor.description}`)
        const toFloorPage = Array.from(pc.querySelectorAll("a")).find((a) => a.textContent === `${floor.label} のページへ`)
        expect(toFloorPage?.getAttribute("href"), "the info center links to the floor page").toBe(floor.url)
        const contact = Array.from(pc.querySelectorAll("a")).filter((a) => a.textContent === "Contact")
        expect(contact, "the PC ends with Contact").toHaveLength(1)
    })

    it("passes the searches to the guide PC", async () => {
        const main = await renderMain()
        const pc = guidePc(main)

        for (const label of ["AI に関わるもの", "設計に関わるもの", "いちばん得意な技術", "建物の構成を見る"]) {
            expect(pc.textContent, label).toContain(label)
        }
    })

    it("starts on 1F without JavaScript, with the 1F room names in the HTML", async () => {
        const main = await renderMain()
        const map = currentMap(main)
        const expected = layoutFloor(
            findFloor("1f"),
            ENTRIES.filter((e) => e.floor === "1f")
        ).rooms.map((room) => room.name)

        expect(main.querySelector(`${GUIDE} button[data-floor="1f"]`)?.getAttribute("aria-pressed")).toBe("true")
        expect(map.getAttribute("data-floor")).toBe("1f")
        expect(Array.from(map.querySelectorAll('[data-part="label"]')).map((el) => el.textContent)).toEqual(expected)
    })

    it("does not reorder the shared FLOORS definition", async () => {
        await renderMain()

        expect(FLOORS.map((floor) => floor.url)).toEqual(["/b1", "/1f", "/2f", "/3f", "/rf"])
    })
})

describe("home order and content", () => {
    it("puts Contact and its sentence first right under the h1", async () => {
        const main = await renderMain()
        const heading = main.querySelector("h1") as HTMLElement
        const first = heading.nextElementSibling?.firstElementChild

        expect(first, "first element under the heading").not.toBeNull()
        expect(first!.contains(contactLink(main))).toBe(true)
        expect(first!.contains(elementWithText(main, CONTACT_NOTE) ?? null)).toBe(true)
    })

    it("places the h1, Contact, the floor guide, the map and the guide PC in that order", async () => {
        const main = await renderMain()
        const heading = main.querySelector("h1") as HTMLElement
        const link = contactLink(main)
        const guide = main.querySelector(GUIDE) as HTMLElement
        const layer = main.querySelector("[data-floor-layer]") as HTMLElement

        expect(precedes(heading, link)).toBe(true)
        expect(precedes(link, guide)).toBe(true)
        expect(precedes(guide, layer)).toBe(true)
        expect(precedes(layer, guidePc(main))).toBe(true)
    })

    it("shows no text besides the title, Contact and its sentence outside the guide, the maps and the guide PC", async () => {
        const main = withoutGuidePcAndMaps(await renderMain())
        main.querySelectorAll(`script, ${GUIDE}`).forEach((el) => el.remove())

        expect(main.textContent).toBe([TITLE, "Contact", WALK_DOOR, CONTACT_NOTE].join(""))
    })

    it("shows no `$ command` line outside the guide PC", async () => {
        const main = withoutGuidePcAndMaps(await renderMain())
        const lines = Array.from(main.querySelectorAll("*")).map((el) => el.textContent ?? "")

        expect(lines.some((text) => text.trimStart().startsWith("$ "))).toBe(false)
    })
})

describe("home first screen (the lodge seen from outside)", () => {
    async function renderDocument(): Promise<Document> {
        const html = renderToStaticMarkup(await TopPage())
        return new DOMParser().parseFromString(html, "text/html")
    }
    const entrances = (doc: Document) => Array.from(doc.querySelectorAll<HTMLElement>('[data-part="lodge-entrance"]'))

    it("is in the HTML from the start as one button, outside <main>", async () => {
        const doc = await renderDocument()
        const found = entrances(doc)
        expect(found, "one first screen").toHaveLength(1)
        const [entrance] = found
        expect(entrance.tagName).toBe("BUTTON")
        expect(entrance.getAttribute("type")).toBe("button")
        expect(entrance.closest("main"), "not inside main").toBeNull()
        expect(precedes(entrance, doc.querySelector("main")!), "before main").toBe(true)
    })

    it("is hidden unless <html> carries data-lodge=\"outside\", so the info center reads without JavaScript", async () => {
        const [entrance] = entrances(await renderDocument())
        expect(entrance.classList.contains("hidden"), "hidden by default").toBe(true)
        expect(entrance.classList.contains("lodge-outside:flex"), "shown by the lodge-outside variant").toBe(true)
        // The info center is in <main> as before (the tests above), next to the first screen.
    })

    it("holds only the title, the exterior and the one line", async () => {
        const [entrance] = entrances(await renderDocument())
        expect(entrance.textContent).toBe(`${TITLE}建物を押すと、中に入ります`)
        expect(entrance.querySelectorAll('[data-part="lodge-exterior"]').length, "the exterior").toBeGreaterThan(0)
        expect(entrance.querySelector("a, button, h1, h2, input"), "nothing else to press or read as a heading").toBeNull()
    })

    it("keeps the single h1 in <main>", async () => {
        const doc = await renderDocument()
        expect(doc.querySelectorAll("h1")).toHaveLength(1)
        expect(doc.querySelector("h1")!.closest("main")).not.toBeNull()
    })
})

describe("home walk (without JavaScript)", () => {
    const renderDocument = async () => new DOMParser().parseFromString(renderToStaticMarkup(await TopPage()), "text/html")

    it("has the layer of the walk between the first screen and <main>, hidden unless <html> says that the walk is on", async () => {
        const doc = await renderDocument()
        const layers = doc.querySelectorAll<HTMLElement>('[data-part="walk-layer"]')
        expect(layers).toHaveLength(1)
        const [layer] = layers
        expect(precedes(doc.querySelector('[data-part="lodge-entrance"]')!, layer)).toBe(true)
        expect(precedes(layer, doc.querySelector("main")!)).toBe(true)
        const displays = Array.from(layer.classList).filter((cls) => /(^|:)(hidden|block|flex|grid)$/.test(cls))
        expect(displays).toEqual(["hidden", expect.stringMatching(/^walk-on:/)])
        expect([...layer.classList]).toEqual(expect.arrayContaining(["fixed", "h-dvh", "z-ds-walk", "bg-ds-bg"]))
    })

    it("holds only the line of the loading and the door to the guidebook in the layer", async () => {
        const doc = await renderDocument()
        const layer = doc.querySelector<HTMLElement>('[data-part="walk-layer"]')!
        const buttons = layer.querySelectorAll("a, button")
        expect(Array.from(buttons, ({ textContent }) => textContent)).toEqual(["攻略本"])
        buttons[0].remove()
        expect(layer.textContent).toBe("山荘の扉を開けています…")
    })

    it("keeps the place of the door to the walk beside Contact, but does not show a door that cannot open", async () => {
        const main = await renderMain()
        const doors = Array.from(main.querySelectorAll("button")).filter(({ textContent }) => textContent === WALK_DOOR)
        expect(doors).toHaveLength(1)
        const [door] = doors
        const [contact, note] = [contactLink(main), elementWithText(main, CONTACT_NOTE)!]
        expect([contact.parentElement!.contains(door), precedes(contact, door), precedes(door, note)]).toEqual([true, true, true])
        expect([door.type, door.dataset.primary]).toEqual(["button", undefined])
        expect(door.closest(".hidden, .invisible")).not.toBeNull()
    })
})

describe("home line for a walk that failed (without JavaScript)", () => {
    it("has its place read out between Contact and the floor guide, with nothing in it", async () => {
        const main = await renderMain()
        const places = main.querySelectorAll<HTMLElement>('[role="status"]')
        expect(places).toHaveLength(1)
        expect(places[0].childNodes).toHaveLength(0)
        expect([precedes(contactLink(main), places[0]), precedes(places[0], main.querySelector(GUIDE)!)]).toEqual([true, true])
    })
})

describe("home source", () => {
    it("does not import lib/stats", () => {
        const source = fs.readFileSync(path.resolve(__dirname, "page.tsx"), "utf-8")

        expect(source).not.toContain("@/lib/stats")
    })

    it("is no longer forced to render dynamically", () => {
        expect("dynamic" in pageModule).toBe(false)
    })

    it("has removed the stats module and its test", () => {
        const root = path.resolve(__dirname, "..")

        expect(fs.existsSync(path.join(root, "lib/stats.ts"))).toBe(false)
        expect(fs.existsSync(path.join(root, "lib/__tests__/stats.test.ts"))).toBe(false)
    })

    it("has removed the unused home view model and its test", () => {
        expect(fs.existsSync(path.resolve(__dirname, "home-view-model.ts"))).toBe(false)
        expect(fs.existsSync(path.resolve(__dirname, "home-view-model.test.ts"))).toBe(false)
    })
})

describe("home metadata and structured data", () => {
    it("exports metadata for the root path", () => {
        const { metadata } = pageModule

        expect(metadata.title).toBe("Home")
        expect(metadata.description).toBe(DESCRIPTION)
        expect(metadata.alternates?.canonical).toBe(ORIGIN_ROOT)
        expect(metadata.openGraph).toMatchObject({
            title: "Home | onclimb",
            description: DESCRIPTION,
            url: ORIGIN_ROOT,
        })
    })

    it("keeps the shared default image for og:image and twitter:image", () => {
        const { metadata } = pageModule
        expect(metadata.openGraph).toMatchObject({ images: [expect.objectContaining({ url: "/og-default.png" })] })
        expect(metadata.twitter).toMatchObject({ images: ["/og-default.png"] })
    })

    it("embeds WebSite JSON-LD", async () => {
        const main = await renderMain()
        const scripts = main.querySelectorAll('script[type="application/ld+json"]')

        expect(scripts).toHaveLength(1)
        expect(JSON.parse(scripts[0].textContent ?? "")).toEqual({
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: "onclimb",
            url: ORIGIN_ROOT,
            description: DESCRIPTION,
            inLanguage: "ja-JP",
        })
    })
})
