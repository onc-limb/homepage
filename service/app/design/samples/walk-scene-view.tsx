"use client"

import { useEffect, useRef, useState } from "react"

import type { WalkScene } from "@/components/walk/scene"
import { DoorButton } from "@/components/ds/DoorButton"
import { FloorMap } from "@/components/ds/FloorMap"
import { ENTRANCE_FLOOR, findFloor, type FloorId } from "@/lib/building/floors"
import type { FloorLayout } from "@/lib/building/layout"
import { buildModel } from "@/lib/walk/model"
import { buildWorld } from "@/lib/walk/world"

const FRAME_HEIGHT = 400
// 「全体」で画面に入れる幅と高さ。いちばん外へ出る 1F も切れない
const WHOLE_VIEW = { w: 1000, h: 640 }
const DISTANCES = [
    { near: false, name: "全体" },
    { near: true, name: "歩くときの近さ" },
]

function SceneFrame({ layout, near }: { layout: FloorLayout; near: boolean }) {
    const host = useRef<HTMLDivElement>(null)
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        let closed = false
        let scene: WalkScene | undefined
        // ブラウザーでだけ通る所で読み、three をサーバー側の成果物に入れない
        if (typeof window !== "undefined") {
            import("@/components/walk/scene")
                .then(({ createScene, WALK_VIEW_LENGTH }) => {
                    if (closed) return
                    const world = buildWorld(layout)
                    const { building } = layout
                    const frame = host.current!
                    scene = createScene(frame, {
                        model: buildModel(layout, world),
                        start: world.start,
                        center: near ? world.start.position : { x: building.w / 2, y: building.h / 2 },
                        viewLength: near ? WALK_VIEW_LENGTH : wholeViewLength(frame),
                    })
                })
                .catch((error: unknown) => {
                    console.error(error)
                    if (!closed) setFailed(true)
                })
        }
        return () => {
            closed = true
            scene?.dispose()
        }
    }, [layout, near])

    if (failed) {
        return (
            <p role="status" className="text-ds-sm text-ds-fg-muted">
                3D の表示を用意できませんでした。
            </p>
        )
    }
    return <div ref={host} className="w-full overflow-hidden" style={{ height: FRAME_HEIGHT }} />
}

// 横長の枠でも、建物を枠いっぱいに見せる
const wholeViewLength = ({ clientWidth: w, clientHeight: h }: HTMLElement): number =>
    Math.min(w, h) * Math.max(WHOLE_VIEW.w / w, WHOLE_VIEW.h / h)

export function WalkSceneView({ layouts }: { layouts: readonly FloorLayout[] }) {
    const [open, setOpen] = useState(false)
    const [floor, setFloor] = useState<FloorId>(ENTRANCE_FLOOR)
    const [near, setNear] = useState(false)
    const layout = layouts.find((candidate) => candidate.floor === floor)!

    return (
        <div className="flex flex-col items-start gap-ds-3">
            <DoorButton aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? "3D を片付ける" : "3D を表示する"}
            </DoorButton>
            {open ? (
                <>
                    <div className="flex flex-wrap gap-ds-2">
                        {layouts.map(({ floor: id }) => (
                            <DoorButton key={id} pressed={id === floor} onClick={() => setFloor(id)}>
                                {findFloor(id).label}
                            </DoorButton>
                        ))}
                    </div>
                    <div className="flex flex-wrap gap-ds-2">
                        {DISTANCES.map((distance) => (
                            <DoorButton
                                key={distance.name}
                                pressed={distance.near === near}
                                onClick={() => setNear(distance.near)}
                            >
                                {distance.name}
                            </DoorButton>
                        ))}
                    </div>
                    <div className="w-full">
                        <SceneFrame key={`${floor} ${near}`} layout={layout} near={near} />
                    </div>
                    <div className="w-full">
                        <FloorMap layout={layout} interactive={false} />
                    </div>
                </>
            ) : null}
        </div>
    )
}
