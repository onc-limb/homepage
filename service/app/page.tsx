import type { Metadata } from "next"

import { HomeInfoCenter } from "@/components/building/HomeInfoCenter"
import { LodgeEntrance } from "@/components/building/LodgeEntrance"
import { WalkDoor } from "@/components/building/WalkDoor"
import { WalkFailure } from "@/components/building/WalkFailure"
import { WalkLayer } from "@/components/building/WalkLayer"
import { CONTACT_DOOR } from "@/components/ds/contact-door"
import { DoorButton } from "@/components/ds/DoorButton"
import { Page } from "@/components/ds/Page"
import { MUTED_PROSE } from "@/components/ds/text-styles"
import { JsonLd } from "@/components/seo"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, type FloorId } from "@/lib/building/floors"
import { buildGuideFloorData, type GuideFloorData } from "@/lib/building/guide"
import { LODGE_HEADING_ID } from "@/lib/building/lodge"
import { layoutFloor, type FloorLayout } from "@/lib/building/layout"
import { runSearches } from "@/lib/building/searches"
import { absoluteUrl, createPageMetadata, LODGE_NAME, SITE_DESCRIPTION, SITE_NAME } from "@/lib/seo"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildProps } from "@/lib/walk/props"

export const metadata: Metadata = createPageMetadata({
    title: "Home",
    description: SITE_DESCRIPTION,
    path: "/",
})

export default async function TopPage() {
    const entries = await getEntries()
    const papersOn = (id: FloorId) => entries.filter((entry) => entry.floor === id)
    const layouts = Object.fromEntries(
        FLOORS.map((floor) => [floor.id, layoutFloor(floor, papersOn(floor.id))])
    ) as Record<FloorId, FloorLayout>
    const guides = Object.fromEntries(
        FLOORS.map((floor) => [floor.id, buildGuideFloorData(layouts[floor.id], papersOn(floor.id))])
    ) as Record<FloorId, GuideFloorData>
    // md を読むモジュールをブラウザーへ渡さないように、物と家具はここで決めて props で渡す
    const floors = FLOORS.map(({ id }) => {
        const props = buildProps(layouts[id], papersOn(id))
        return { layout: layouts[id], props, furniture: buildFurniture(layouts[id], props) }
    })

    return (
        <>
            <LodgeEntrance />
            <WalkLayer floors={floors} />
            <main className="flex-1">
                <JsonLd
                    data={{
                        "@context": "https://schema.org",
                        "@type": "WebSite",
                        name: SITE_NAME,
                        url: absoluteUrl("/"),
                        description: SITE_DESCRIPTION,
                        inLanguage: "ja-JP",
                    }}
                />
                <Page title={LODGE_NAME} titleId={LODGE_HEADING_ID}>
                    <p className="flex flex-wrap items-center gap-x-ds-3 gap-y-ds-2">
                        <DoorButton href={CONTACT_DOOR.href} primary>
                            {CONTACT_DOOR.label}
                        </DoorButton>
                        <WalkDoor />
                        <span className={MUTED_PROSE}>
                            お仕事のご相談、技術的なご相談・壁打ちを受け付けています
                        </span>
                    </p>
                    <WalkFailure />
                    <div className="mt-ds-4">
                        <HomeInfoCenter layouts={layouts} guides={guides} searches={runSearches(entries)} />
                    </div>
                </Page>
            </main>
        </>
    )
}
