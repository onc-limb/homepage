"use client"

import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { CONTACT_DOOR } from "@/components/ds/contact-door"
import { DoorButton } from "@/components/ds/DoorButton"
import { FOCUS_RING_INSET } from "@/components/ds/focus-styles"
import { PREFERS_REDUCED_MOTION_QUERY, STAIRS_COVER_MS, STAIRS_COVER_TRANSITION } from "@/components/ds/motion-styles"
import { ENTRANCE_FLOOR, findFloor, FLOORS, type FloorId } from "@/lib/building/floors"
import type { FloorLayout } from "@/lib/building/layout"
import type { Furniture } from "@/lib/walk/furniture"
import { buildModel } from "@/lib/walk/model"
import type { View } from "@/lib/walk/motion"
import type { Prop } from "@/lib/walk/props"
import { readWalkSave, writeWalkSave } from "@/lib/walk/save"
import { itemBoxes, propLabels } from "@/lib/walk/shapes"
import { buildWorld, type World } from "@/lib/walk/world"

import type { Game } from "./game"
import { WalkWindow } from "./WalkWindow"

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
const EXAMINE_GUIDE = "手の届く物は、Enter・スペース・E で調べます。"
const OPEN_KEYS = ["Enter", "NumpadEnter", "Space", "KeyE"]
/** Home の層も、React が動くまで同じ文を出す。 */
export const WALK_LOADING_LINE = "山荘の扉を開けています…"
const SCROLL_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]

export interface WalkFloor {
    layout: FloorLayout
    props: readonly Prop[]
    furniture: readonly Furniture[]
}

interface WalkScreenProps {
    floors: readonly WalkFloor[] // 参照が変わると作り直すので、同じ値を渡し続ける
    floor?: FloorId // 途中で変えるときは key で作り直す
    onGuide(): void
    onFail(): void
    onFloor(floor: FloorId): void // 始まったときと階を移ったときの、今いる階
    onLeave?(): void // 入口の扉から外へ出る。無ければ出るボタンを出さない
}

const floorName = (id: FloorId) => `${findFloor(id).label} ${findFloor(id).navName}`

// 渡された階の中の上下。上の階へを先にする
function movesFrom(floors: readonly WalkFloor[], from: FloorId) {
    const order = FLOORS.map(({ id }) => id).filter((id) => floors.some(({ layout }) => layout.floor === id))
    const at = order.indexOf(from)
    return [
        { floor: order[at + 1], way: "上" },
        { floor: order[at - 1], way: "下" },
    ].flatMap(({ floor, way }) => (floor ? [{ floor, text: `${way}の階へ（${floorName(floor)}）` }] : []))
}

/** 通れない家具と物をよけて歩く world。見本の「全体」の絵も同じものから描く。 */
export function worldOf({ layout, props, furniture }: WalkFloor) {
    const solids = [...props, ...furniture.filter(({ passable }) => !passable)]
    return buildWorld(layout, solids.map(({ rect }) => rect))
}

// 重ねる枠は押しても下の歩く所へ届くようにし、ボタンだけが受ける。右の余白は、狭い幅で 1 行に収めるために詰める
function Control({ children }: { children: ReactNode }) {
    return <span className="pointer-events-auto flex whitespace-nowrap [&>*]:pr-ds-2">{children}</span>
}

/** 山荘を歩く画面。親の要素いっぱいに広がる。 */
export function WalkScreen({ floors, floor, onGuide, onFail, onFloor, onLeave }: WalkScreenProps) {
    const host = useRef<HTMLDivElement>(null)
    const game = useRef<Game>(null)
    // 読み込みの間に押された視点を、作った game に伝える
    const wanted = useRef<View>(null)
    const [loading, setLoading] = useState(true)
    const [view, setView] = useState<View>("above")
    const [reach, setReach] = useState<Prop | null>(null)
    const [opened, setOpened] = useState<Prop | null>(null)
    const [guided, setGuided] = useState(false)
    const [current, setCurrent] = useState<FloorId>(ENTRANCE_FLOOR)
    // 覆っているあいだは true、薄れているあいだは false
    const [cover, setCover] = useState<boolean | null>(null)
    const [arrival, setArrival] = useState("")
    const climb = useRef<(to: FloorId) => void>(null)
    const leave = useRef<() => void>(null)
    // floors が変わって作り直すときに、階段で移った先の階を floor より優先する
    const standing = useRef<FloorId>(undefined)

    const examine = (prop: Prop | null) => {
        game.current?.setPaused(prop !== null)
        setOpened(prop)
    }
    const close = () => {
        host.current?.focus({ preventScroll: true })
        examine(null)
    }
    const arrive = useEffectEvent(examine)
    const fail = useEffectEvent((error: unknown) => {
        console.error(error)
        setLoading(false)
        onFail()
    })
    const tellFloor = useEffectEvent((id: FloorId) => onFloor(id))

    useEffect(() => {
        let closed = false
        let created: Game | undefined
        let shown: FloorId
        let timer: ReturnType<typeof setTimeout> | undefined
        // 外へ出た後は、扉の前の場所を書き戻さない
        let left = false
        const keep = () => {
            if (created && !left) writeWalkSave({ floor: shown, ...created.place(), view: wanted.current! })
        }
        window.addEventListener("pagehide", keep)
        // ブラウザーでだけ通る所で読み、three をサーバー側の成果物に入れない
        if (typeof window !== "undefined") {
            import("./game")
                .then(({ createGame }) => {
                    if (closed) return
                    const built = floors.map((data) => ({ ...data, world: worldOf(data) }))
                    const kept = readWalkSave(new Map(built.map(({ layout, world }) => [layout.floor, world])))
                    const from = standing.current ?? floor
                    const save = from && kept?.floor !== from ? null : kept
                    const dataOf = (id: FloorId) => built.find((candidate) => candidate.layout.floor === id)!
                    const open = (id: FloorId, start?: World["start"]) => {
                        const { layout, props, furniture, world } = dataOf(id)
                        const model = buildModel(layout, world, {
                            props,
                            boxes: itemBoxes(props, furniture),
                            propLabels: propLabels(props),
                        })
                        keep()
                        // 生きている scene を 1 つにする。作れなかったときに、片付けた game を残さない
                        created?.dispose()
                        game.current = null
                        created = undefined
                        // 前の階の窓と調べるボタンを残さない
                        setOpened(null)
                        setReach(null)
                        created = game.current = createGame(host.current!, {
                            world,
                            props,
                            model,
                            start: start ?? world.start,
                            onArrive: (prop) => arrive(prop),
                            onReach: setReach,
                            onWalk: () => setGuided(false),
                        })
                        shown = standing.current = id
                        wanted.current ??= save?.view ?? "above"
                        created.setView(wanted.current)
                        setView(wanted.current)
                        setCurrent(id)
                        tellFloor(id)
                    }
                    // floors が変わって作り直したときに、前の覆いと知らせを残さない
                    setCover(null)
                    setArrival("")
                    open(save?.floor ?? from ?? ENTRANCE_FLOOR, save ?? undefined)
                    setGuided(!save)
                    setLoading(false)

                    const move = (to: FloorId) => {
                        const { stand } = dataOf(to).props.find(({ kind }) => kind === "stairs")!
                        open(to, { position: stand, facing: { x: -1, y: 0 } })
                        setArrival(`${floorName(to)}に着きました`)
                    }
                    leave.current = () => {
                        const { start } = dataOf(ENTRANCE_FLOOR).world
                        writeWalkSave({ floor: ENTRANCE_FLOOR, ...start, view: wanted.current! })
                        left = true
                    }
                    // 読み込みの catch が届かないので、移るときの例外はここで受ける
                    const attempt = (run: () => void) => {
                        try {
                            run()
                        } catch (error) {
                            setCover(null)
                            fail(error)
                        }
                    }
                    const later = (run: () => void) => {
                        timer = setTimeout(() => {
                            timer = undefined
                            attempt(run)
                        }, STAIRS_COVER_MS)
                    }
                    climb.current = (to) => {
                        // 移っている間に押しても、2 階ぶん移らない
                        if (!created || timer !== undefined || to === shown) return
                        host.current!.focus({ preventScroll: true })
                        setOpened(null)
                        setGuided(false)
                        if (window.matchMedia(PREFERS_REDUCED_MOTION_QUERY).matches) return attempt(() => move(to))
                        setCover(true)
                        later(() => {
                            move(to)
                            // 覆いが消えるまでは歩かせない
                            game.current!.setPaused(true)
                            setCover(false)
                            later(() => {
                                game.current!.setPaused(false)
                                setCover(null)
                            })
                        })
                    }
                })
                .catch((error: unknown) => {
                    if (!closed) fail(error)
                })
        }
        return () => {
            closed = true
            clearTimeout(timer)
            climb.current = null
            leave.current = null
            window.removeEventListener("pagehide", keep)
            keep()
            game.current = null
            created?.dispose()
        }
    }, [floors, floor])

    const changeView = () => {
        wanted.current = VIEWS[view].next
        setView(wanted.current)
        game.current?.setView(wanted.current)
        // 続けてキーで歩けるようにする
        if (!opened) host.current?.focus({ preventScroll: true })
    }
    const openByKey = (event: KeyboardEvent) => {
        const modified = event.shiftKey || event.ctrlKey || event.altKey || event.metaKey
        if (event.target !== event.currentTarget || modified) return
        // 覆っているあいだは game が止まっているので、ページが動かないようにここで受ける
        if (cover !== null && SCROLL_KEYS.includes(event.code)) event.preventDefault()
        if (!reach || opened || cover !== null || event.repeat || !OPEN_KEYS.includes(event.code)) return
        event.preventDefault()
        examine(reach)
    }

    return (
        // tabIndex は、押してもボタンにフォーカスが移らないブラウザーで、Escape が届くようにするため
        <div
            tabIndex={-1}
            className="relative h-full w-full overflow-hidden"
            onKeyDown={(event) => {
                if (event.key === "Escape" && opened) close()
            }}
        >
            <div
                ref={host}
                tabIndex={0}
                role="application"
                aria-label={`${VIEWS[view].guide}${EXAMINE_GUIDE}`}
                onKeyDown={openByKey}
                className={`h-full w-full touch-manipulation overflow-hidden ${FOCUS_RING_INSET}`}
            />
            {/* 移るときに作ると最初の transition が動かないので、いつも置く */}
            <div
                className="pointer-events-none absolute inset-0 bg-ds-bg"
                style={{ opacity: cover ? 1 : 0, transition: STAIRS_COVER_TRANSITION }}
            />
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-ds-2">
                <div className="flex items-start justify-between gap-ds-2">
                    <Control>
                        <DoorButton onClick={changeView}>
                            視点<span className="sr-only md:not-sr-only md:whitespace-nowrap">: {VIEWS[view].name}</span>
                        </DoorButton>
                    </Control>
                    <div className="flex gap-ds-2">
                        <Control>
                            <DoorButton onClick={onGuide}>攻略本</DoorButton>
                        </Control>
                        <Control>
                            <DoorButton href={CONTACT_DOOR.href} primary>
                                連絡する
                            </DoorButton>
                        </Control>
                    </div>
                </div>
                <div className="flex flex-col items-center gap-ds-2 text-ds-sm text-ds-fg-muted">
                    {loading ? (
                        <p role="status" className="bg-ds-bg p-ds-2">
                            {WALK_LOADING_LINE}
                        </p>
                    ) : null}
                    {guided && !opened ? <p className="bg-ds-bg p-ds-2">行きたい場所や物をタップ（矢印キーでも歩けます）</p> : null}
                    <div aria-live="polite">
                        {reach && !opened && cover === null ? (
                            <Control>
                                <DoorButton onClick={() => examine(reach)}>{`調べる（${reach.name}）`}</DoorButton>
                            </Control>
                        ) : null}
                    </div>
                </div>
            </div>
            {opened ? (
                <WalkWindow
                    prop={opened}
                    moves={opened.kind === "stairs" ? movesFrom(floors, current) : []}
                    onMove={(to) => climb.current?.(to)}
                    onClose={close}
                    onLeave={
                        opened.kind === "entrance" && onLeave
                            ? () => {
                                  leave.current?.()
                                  onLeave()
                              }
                            : undefined
                    }
                />
            ) : null}
            {/* 文と一緒に現れる要素は読み上げられないことがあるので、いつも置く */}
            <p role="status" className="sr-only">
                {arrival}
            </p>
        </div>
    )
}
