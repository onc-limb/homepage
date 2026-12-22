// 山荘で調べられる物（種類・文・場所）の一覧と、手が届く物を決める純粋関数だけを置くモジュール。
// 中身は攻略本と同じデータから作り、部屋の名前・説明・行き先は buildGuideFloorData の値を使う。
// 座標は layout.ts の傾ける前のもの。

import { findFloor, findGroup, toVirtualPath } from "../building/floors"
import { buildGuideFloorData, type GuideEntry, type GuideFloorData, type GuidePaperLine } from "../building/guide"
import { roomIdOf, type FloorLayout, type Point, type Rect, type RoomLayout } from "../building/layout"
import { isClear, type World } from "./world"

export type PropKind = "bookshelf" | "desk" | "frame" | "reception" | "board" | "stairs" | "guide-pc" | "entrance"

export interface PropPaper extends GuidePaperLine {
    href: string
}

export type PropLink = GuideFloorData["rooms"][number]["link"]

export interface Prop {
    id: string // 同じ階の中で重ならない
    kind: PropKind
    name: string
    description: string
    papers: PropPaper[]
    link: PropLink | null
    rect: Rect
    stand: Point // 調べるときに立つ場所
}

export class PropsInputError extends Error {
    constructor(message: string) {
        super(message)
        this.name = "PropsInputError"
    }
}

const REACH = 30
const STAND_GAP = 16 // 物の縁からキャラクターの中心まで
const WALL_FACE = 3 // 壁の線から、壁の内側の面まで
const SHELF = { depth: 14, maxLength: 110, endGap: 8 }
const FRAME_DEPTH = 4
const PROFILE_CENTER_RATIO = { bookshelf: 1 / 4, frame: 3 / 4 }
const DESK = { w: 60, h: 28, fromBack: 90 }
const RECEPTION = { w: 120, h: 24, fromBack: 100 }
const BOARD = { w: 60, h: 6, fromBack: 110 }
const GUIDE_PC = { x: 560, w: 34, h: 14 }

// 物のどちら側に立つか。front は手前（y が大きい側）
type Side = "front" | "back" | "left" | "right"

function standAt({ x, y, w, h }: Rect, side: Side): Point {
    if (side === "front") return { x: x + w / 2, y: y + h + STAND_GAP }
    if (side === "back") return { x: x + w / 2, y: y - STAND_GAP }
    if (side === "left") return { x: x - STAND_GAP, y: y + h / 2 }
    return { x: x + w + STAND_GAP, y: y + h / 2 }
}

const place = (rect: Rect, side: Side): Pick<Prop, "rect" | "stand"> => ({ rect, stand: standAt(rect, side) })

const centered = (room: Rect, { w, h, fromBack }: { w: number; h: number; fromBack: number }): Rect => ({
    x: room.x + (room.w - w) / 2,
    y: room.y + fromBack,
    w,
    h,
})

// 奥の外壁に背を付ける物。ratio は、中心が部屋の幅のどこに来るか
const onBackWall = (room: Rect, ratio: number, length: number, depth: number): Rect => ({
    x: room.x + room.w * ratio - length / 2,
    y: room.y + WALL_FACE,
    w: length,
    h: depth,
})

const shelfLength = (side: number): number => Math.min(SHELF.maxLength, side - SHELF.endGap * 2)

// 手前の列の部屋は奥の辺に扉があるので、棚は左の壁に付ける
function roomShelf({ rect, row }: RoomLayout): Pick<Prop, "rect" | "stand"> {
    if (row === "back") return place(onBackWall(rect, 0.5, shelfLength(rect.w), SHELF.depth), "front")
    const h = shelfLength(rect.h)
    return place({ x: rect.x + WALL_FACE, y: rect.y + (rect.h - h) / 2, w: SHELF.depth, h }, "right")
}

function profileProps(room: RoomLayout, link: PropLink, entries: readonly GuideEntry[]): Prop[] {
    const root = `${toVirtualPath(findGroup("profile").url)}/`
    const desk: PropPaper[] = []
    const interests: PropPaper[] = []
    const certs: PropPaper[] = []
    for (const { path, group, title, excerpt, href } of entries) {
        if (group !== "profile") continue
        const file = path.startsWith(root) ? path.slice(root.length) : null
        const papers =
            file === "README.md" ? desk : file?.startsWith("interests/") ? interests : file?.startsWith("certs/") ? certs : null
        if (!papers) throw new PropsInputError(`Profile entry ${path} is not on the desk, the bookshelf or the frame`)
        papers.push({ title, line: excerpt, href })
    }

    return [
        {
            id: `desk:${room.id}`,
            kind: "desk",
            name: "机: 自己紹介",
            description: "机の上に、自己紹介の紙が置いてあります。",
            papers: desk,
            link,
            ...place(centered(room.rect, DESK), "front"),
        },
        {
            id: `bookshelf:${room.id}`,
            kind: "bookshelf",
            name: "本棚: 関心",
            description: "変わらず持ち続けている関心の本が並んでいます。",
            papers: interests,
            link,
            ...place(onBackWall(room.rect, PROFILE_CENTER_RATIO.bookshelf, SHELF.maxLength, SHELF.depth), "front"),
        },
        {
            id: `frame:${room.id}`,
            kind: "frame",
            name: "額: 資格",
            description: "取得した資格の額が、壁に掛かっています。",
            papers: certs,
            link,
            ...place(onBackWall(room.rect, PROFILE_CENTER_RATIO.frame, SHELF.maxLength, FRAME_DEPTH), "front"),
        },
    ]
}

function roomProps(room: RoomLayout, data: GuideFloorData["rooms"][number], entries: readonly GuideEntry[]): Prop[] {
    const { name, description, link } = data
    if (room.group === "profile") return profileProps(room, link, entries)

    const prop = (kind: PropKind, placed: Pick<Prop, "rect" | "stand">): Prop => ({
        id: `${kind}:${room.id}`,
        kind,
        name,
        description,
        // 屋上の部屋の紙は外部リンクそのものなので、案内板には紙を置かず link だけを持たせる
        papers:
            room.group === null
                ? []
                : entries
                      .filter((entry) => entry.group === room.group && roomIdOf(entry) === room.id)
                      .map(({ title, excerpt, href }) => ({ title, line: excerpt, href })),
        link,
        ...placed,
    })

    if (room.group === null) return [prop("board", place(centered(room.rect, BOARD), "front"))]
    // 受付の客は扉の側に立つ
    if (room.group === "contact") return [prop("reception", place(centered(room.rect, RECEPTION), "back"))]
    return [prop("bookshelf", roomShelf(room))]
}

// 部屋に属さない物。案内人の PC と入口の扉は、入口のある階だけにある
function floorProps({ floor, corridor, stairs, ground }: FloorLayout): Prop[] {
    const stairsProp: Prop = {
        id: "stairs",
        kind: "stairs",
        name: "階段",
        description: "ほかの階へ続く階段です。",
        papers: [],
        link: null,
        ...place({ ...stairs }, "front"),
    }
    if (!ground) return [stairsProp]

    const { description, url } = findFloor(floor)
    return [
        stairsProp,
        {
            id: "guide-pc",
            kind: "guide-pc",
            name: "案内人の PC",
            description,
            papers: [],
            link: { label: "攻略本で見る", href: url, external: false },
            ...place({ x: GUIDE_PC.x, y: corridor.y + WALL_FACE, w: GUIDE_PC.w, h: GUIDE_PC.h }, "front"),
        },
        {
            id: "entrance",
            kind: "entrance",
            name: "入口の扉",
            description: "外へ出る扉です。",
            papers: [],
            link: null,
            ...place({ ...ground.entrance }, "left"),
        },
    ]
}

export function buildProps(layout: FloorLayout, entries: readonly GuideEntry[]): Prop[] {
    const guide = buildGuideFloorData(layout, entries)
    // guide.rooms は layout.rooms と同じ順
    return [...layout.rooms.flatMap((room, i) => roomProps(room, guide.rooms[i], entries)), ...floorProps(layout)]
}

const distanceTo = ({ x, y, w, h }: Rect, point: Point): number =>
    Math.hypot(Math.max(x - point.x, 0, point.x - x - w), Math.max(y - point.y, 0, point.y - y - h))

export function propInReach(world: World, props: readonly Prop[], at: Point): Prop | null {
    // 物の横や裏からも届くように、見通しは壁だけで確かめる
    const wallsOnly: World = { ...world, obstacles: [] }
    // 壁の向こうの物が一番近くても手前の物を返せるように、先に絞ってから選ぶ
    const reachable = props.filter((prop) => distanceTo(prop.rect, at) <= REACH && isClear(wallsOnly, at, prop.stand))
    if (reachable.length === 0) return null
    return reachable.reduce((best, prop) => (distanceTo(prop.rect, at) < distanceTo(best.rect, at) ? prop : best))
}
