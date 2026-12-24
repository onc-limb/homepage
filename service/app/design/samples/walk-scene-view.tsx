"use client"

import { useEffect, useRef, useState, type ComponentProps } from "react"

import { DoorButton } from "@/components/ds/DoorButton"
import { FloorMap } from "@/components/ds/FloorMap"
import { WalkScreen, worldOf, type WalkFloor } from "@/components/walk/WalkScreen"
import { ENTRANCE_FLOOR, findFloor, type FloorId } from "@/lib/building/floors"
import { buildModel } from "@/lib/walk/model"
import { itemBoxes } from "@/lib/walk/shapes"

const FRAME_HEIGHT = 400
const WALK_HEIGHT = "min(600px, 80vh)"
// 「全体」で画面に入れる幅と高さ。いちばん外へ出る 1F も切れない
const WHOLE_VIEW = { w: 1000, h: 640 }
const DISTANCES = [
    { near: false, name: "全体" },
    { near: true, name: "歩くときの近さ" },
]
const FAILED = "3D の表示を用意できませんでした。"

function Message({ children }: { children: string }) {
    return (
        <p role="status" className="text-ds-sm text-ds-fg-muted">
            {children}
        </p>
    )
}

function WalkFrame({ floors, floor, onFloor }: Pick<ComponentProps<typeof WalkScreen>, "floors" | "floor" | "onFloor">) {
    const [failed, setFailed] = useState(false)
    const [asked, setAsked] = useState(false)

    if (failed) return <Message>{FAILED}</Message>
    return (
        <>
            <div style={{ height: WALK_HEIGHT }}>
                <WalkScreen floors={floors} floor={floor} onFloor={onFloor} onGuide={() => setAsked(true)} onFail={() => setFailed(true)} />
            </div>
            <Message>{asked ? "攻略本が押されました。" : ""}</Message>
        </>
    )
}

function WholeFrame({ floor }: { floor: WalkFloor }) {
    const host = useRef<HTMLDivElement>(null)
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        let closed = false
        let scene: { dispose(): void } | undefined
        // ブラウザーでだけ通る所で読み、three をサーバー側の成果物に入れない
        if (typeof window !== "undefined") {
            import("@/components/walk/scene")
                .then(({ createScene }) => {
                    if (closed) return
                    const { layout, props, furniture } = floor
                    const world = worldOf(floor)
                    const { building } = layout
                    const frame = host.current!
                    // 「全体」では札が重なるので、部屋の札だけにする
                    const model = buildModel(layout, world, { props, boxes: itemBoxes(props, furniture), propLabels: [] })
                    scene = createScene(frame, {
                        model,
                        start: world.start,
                        center: { x: building.w / 2, y: building.h / 2 },
                        viewLength: wholeViewLength(frame),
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
    }, [floor])

    if (failed) return <Message>{FAILED}</Message>
    return <div ref={host} className="w-full overflow-hidden" style={{ height: FRAME_HEIGHT }} />
}

// 横長の枠でも、建物を枠いっぱいに見せる
const wholeViewLength = ({ clientWidth: w, clientHeight: h }: HTMLElement): number =>
    Math.min(w, h) * Math.max(WHOLE_VIEW.w / w, WHOLE_VIEW.h / h)

export function WalkSceneView({ floors }: { floors: readonly WalkFloor[] }) {
    const [open, setOpen] = useState(false)
    const [floor, setFloor] = useState<FloorId>(ENTRANCE_FLOOR)
    const [near, setNear] = useState(false)
    // 歩く画面は、ボタンを押したときだけ作り直す。階段で階が変わっても作り直さない
    const [walk, setWalk] = useState<{ floor?: FloorId; times: number }>({ times: 0 })
    const restart = (next?: FloorId) => setWalk(({ times }) => ({ floor: next, times: times + 1 }))
    const shown = floors.find((candidate) => candidate.layout.floor === floor)!

    return (
        <div className="flex flex-col items-start gap-ds-3">
            <DoorButton
                aria-expanded={open}
                onClick={() => {
                    setOpen(!open)
                    restart()
                }}
            >
                {open ? "3D を片付ける" : "3D を表示する"}
            </DoorButton>
            {open ? (
                <>
                    <div className="flex flex-wrap gap-ds-2">
                        {floors.map(({ layout: { floor: id } }) => (
                            <DoorButton
                                key={id}
                                pressed={id === floor}
                                onClick={() => {
                                    if (id === floor) return
                                    setFloor(id)
                                    restart(id)
                                }}
                            >
                                {findFloor(id).label}
                            </DoorButton>
                        ))}
                    </div>
                    <div className="flex flex-wrap gap-ds-2">
                        {DISTANCES.map((distance) => (
                            <DoorButton
                                key={distance.name}
                                pressed={distance.near === near}
                                onClick={() => {
                                    if (distance.near === near) return
                                    setNear(distance.near)
                                    restart()
                                }}
                            >
                                {distance.name}
                            </DoorButton>
                        ))}
                    </div>
                    <div className="w-full">
                        {near ? (
                            <WalkFrame key={walk.times} floors={floors} floor={walk.floor} onFloor={setFloor} />
                        ) : (
                            <WholeFrame key={floor} floor={shown} />
                        )}
                    </div>
                    <div className="w-full">
                        <FloorMap layout={shown.layout} interactive={false} />
                    </div>
                </>
            ) : null}
        </div>
    )
}
