"use client"

import { useEffect, useRef, useState } from "react"

import { DoorButton } from "@/components/ds/DoorButton"
import { FloorMap } from "@/components/ds/FloorMap"
import { FOCUS_RING } from "@/components/ds/focus-styles"
import { ENTRANCE_FLOOR, findFloor, type FloorId } from "@/lib/building/floors"
import type { FloorLayout } from "@/lib/building/layout"
import type { Furniture } from "@/lib/walk/furniture"
import { buildModel } from "@/lib/walk/model"
import type { View } from "@/lib/walk/motion"
import type { Prop } from "@/lib/walk/props"
import { itemBoxes, propLabels } from "@/lib/walk/shapes"
import { buildWorld } from "@/lib/walk/world"

const FRAME_HEIGHT = 400
// 「全体」で画面に入れる幅と高さ。いちばん外へ出る 1F も切れない
const WHOLE_VIEW = { w: 1000, h: 640 }
const DISTANCES = [
    { near: false, name: "全体" },
    { near: true, name: "歩くときの近さ" },
]

const VIEWS: Record<View, { name: string; next: View; guide: string }> = {
    above: {
        name: "斜め上から",
        next: "inside",
        guide: "山荘を歩く。矢印キーか W・A・S・D で歩き、床や物を押すとそこまで歩きます。",
    },
    inside: {
        name: "一人称",
        next: "above",
        guide: "山荘を歩く。↑・↓ か W・S で前後へ、A・D で左右へ歩き、←・→ で向きを変えます。ドラッグで見回し、床や物を押すとそこまで歩きます。",
    },
}

interface SceneFloor {
    layout: FloorLayout
    props: readonly Prop[]
    furniture: readonly Furniture[]
}

function SceneFrame({ floor: { layout, props, furniture }, near }: { floor: SceneFloor; near: boolean }) {
    const host = useRef<HTMLDivElement>(null)
    const [failed, setFailed] = useState(false)
    const [arrived, setArrived] = useState("")
    const [view, setView] = useState<View>("above")
    // 読み込みの間に押されても、作った game に今の視点が伝わるようにする
    const wanted = useRef<View>("above")
    const walker = useRef<{ setView(view: View): void }>(null)

    useEffect(() => {
        let closed = false
        let scene: { dispose(): void } | undefined
        // ブラウザーでだけ通る所で読み、three をサーバー側の成果物に入れない
        if (typeof window !== "undefined") {
            Promise.all([import("@/components/walk/scene"), near ? import("@/components/walk/game") : null])
                .then(([{ createScene, WALK_VIEW_LENGTH }, game]) => {
                    if (closed) return
                    const solids = [...props, ...furniture.filter(({ passable }) => !passable)]
                    const world = buildWorld(layout, solids.map(({ rect }) => rect))
                    const { building } = layout
                    const frame = host.current!
                    const model = buildModel(layout, world, {
                        props,
                        boxes: itemBoxes(props, furniture),
                        // 「全体」では札が重なるので、部屋の札だけにする
                        propLabels: near ? propLabels(props) : [],
                    })
                    if (!game) {
                        scene = createScene(frame, {
                            model,
                            start: world.start,
                            center: { x: building.w / 2, y: building.h / 2 },
                            viewLength: wholeViewLength(frame),
                        })
                        return
                    }
                    const created = game.createGame(frame, {
                        world,
                        props,
                        model,
                        viewLength: WALK_VIEW_LENGTH,
                        onArrive: ({ name }) => setArrived(name),
                    })
                    created.setView(wanted.current)
                    scene = walker.current = created
                })
                .catch((error: unknown) => {
                    console.error(error)
                    if (!closed) setFailed(true)
                })
        }
        return () => {
            closed = true
            walker.current = null
            scene?.dispose()
        }
    }, [layout, props, furniture, near])

    if (failed) {
        return (
            <p role="status" className="text-ds-sm text-ds-fg-muted">
                3D の表示を用意できませんでした。
            </p>
        )
    }
    const walking = near
        ? {
              tabIndex: 0,
              role: "application",
              "aria-label": VIEWS[view].guide,
          }
        : {}
    const changeView = () => {
        wanted.current = VIEWS[view].next
        setView(wanted.current)
        walker.current?.setView(wanted.current)
    }
    return (
        <>
            {near ? <DoorButton onClick={changeView}>{`視点: ${VIEWS[view].name}`}</DoorButton> : null}
            <div
                ref={host}
                {...walking}
                className={`w-full overflow-hidden ${near ? `touch-manipulation ${FOCUS_RING}` : ""}`}
                style={{ height: FRAME_HEIGHT }}
            />
            {near ? (
                <p aria-live="polite" className="text-ds-sm text-ds-fg-muted">
                    {arrived ? `着いた物: ${arrived}` : null}
                </p>
            ) : null}
        </>
    )
}

// 横長の枠でも、建物を枠いっぱいに見せる
const wholeViewLength = ({ clientWidth: w, clientHeight: h }: HTMLElement): number =>
    Math.min(w, h) * Math.max(WHOLE_VIEW.w / w, WHOLE_VIEW.h / h)

export function WalkSceneView({ floors }: { floors: readonly SceneFloor[] }) {
    const [open, setOpen] = useState(false)
    const [floor, setFloor] = useState<FloorId>(ENTRANCE_FLOOR)
    const [near, setNear] = useState(false)
    const shown = floors.find((candidate) => candidate.layout.floor === floor)!

    return (
        <div className="flex flex-col items-start gap-ds-3">
            <DoorButton aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? "3D を片付ける" : "3D を表示する"}
            </DoorButton>
            {open ? (
                <>
                    <div className="flex flex-wrap gap-ds-2">
                        {floors.map(({ layout: { floor: id } }) => (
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
                        <SceneFrame key={`${floor} ${near}`} floor={shown} near={near} />
                    </div>
                    <div className="w-full">
                        <FloorMap layout={shown.layout} interactive={false} />
                    </div>
                </>
            ) : null}
        </div>
    )
}
