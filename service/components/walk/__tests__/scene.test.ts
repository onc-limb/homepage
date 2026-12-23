// @vitest-environment jsdom
import * as THREE from "three"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { parseColorTokens, readSpec } from "@/lib/__tests__/design-system-spec"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, findFloor, type FloorId } from "@/lib/building/floors"
import { layoutFloor, projectTopDown, type Point } from "@/lib/building/layout"
import { buildFurniture } from "@/lib/walk/furniture"
import { buildModel, type Box, type Label, type Model } from "@/lib/walk/model"
import { buildProps } from "@/lib/walk/props"
import { itemBoxes, propLabels } from "@/lib/walk/shapes"
import { buildWorld } from "@/lib/walk/world"

import { createScene, WALK_VIEW_LENGTH, type SceneOptions, type WalkScene } from "../scene"

/**
 * createScene contract tests. Reference: order.md AC-2〜AC-6, Issue #411 / AC-5・AC-6, Issue #412 / AC-4・AC-5・AC-8〜AC-10, Issue #413
 * WebGLRenderer と canvas の 2D だけを偽物にし、描くときに渡された scene と camera から、画面に出るものを確かめる。
 */

type Theme = "light" | "dark"
type Paint = { style: string; font: string; text?: string; rect?: number[] }
type Drawn = THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>
type Frame = { scene: THREE.Scene; camera: THREE.OrthographicCamera }

const { FakeRenderer, renderers } = vi.hoisted(() => {
    class FakeRenderer {
        domElement = document.createElement("canvas")
        frames: Frame[] = []
        localClippingEnabled = false
        live = new Set<object>() // GPU に載ったまま捨てられていないもの
        setPixelRatio = vi.fn()
        setSize = vi.fn()
        dispose = vi.fn()
        forceContextLoss = vi.fn()
        forget = ({ target }: { target: object }) => void this.live.delete(target)
        constructor() {
            renderers.push(this)
        }
        render(scene: THREE.Scene, camera: THREE.OrthographicCamera) {
            scene.updateMatrixWorld()
            camera.updateMatrixWorld()
            scene.traverse((object) => {
                const { isMesh, geometry, material } = object as Drawn
                // Sprite の geometry は three が全体で 1 つだけ持つので数えない
                for (const resource of [isMesh && geometry, material, material?.map]) {
                    if (!resource) continue
                    resource.addEventListener("dispose", this.forget)
                    this.live.add(resource)
                }
            })
            this.frames.push({ scene, camera })
        }
    }
    const renderers: FakeRenderer[] = []
    return { FakeRenderer, renderers }
})

vi.mock("three", async (importOriginal) => ({ ...(await importOriginal<typeof THREE>()), WebGLRenderer: FakeRenderer }))

// 実データの読み込みは model.test.ts と同じ
vi.mock("@/lib/skills", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/skills")>()
    const nodeFs = await import("node:fs")
    const nodePath = await import("node:path")
    const root = nodePath.resolve(__dirname, "../../../docs/skills")
    const files = nodeFs.readdirSync(root, { recursive: true, encoding: "utf-8" }).filter((file) => file.endsWith(".md"))
    const sources = files.map((file) => ({
        key: `./${file.split(nodePath.sep).join("/")}`,
        raw: nodeFs.readFileSync(nodePath.join(root, file), "utf-8"),
    }))
    return { ...actual, getSkills: () => actual.parseSkillSources(sources) }
})

const FLOOR_IDS = FLOORS.map((floor) => floor.id)
const TOKENS = parseColorTokens(readSpec())
const colorIn = (theme: Theme, name: string) => TOKENS.find((token) => token.name === name)![theme]
const html = document.documentElement

const paints = new Map<HTMLCanvasElement, Paint[]>()
const resizeObservers = new Set<{ notify: () => void }>()
const opened = new Set<WalkScene>()
let glyphWidth = 14
let host: HTMLElement

function fakeContext(canvas: HTMLCanvasElement) {
    const paint = (style: string, more: Partial<Paint> = {}) =>
        paints.set(canvas, [...(paints.get(canvas) ?? []), { style, font: context.font, ...more }])
    const context = {
        fillStyle: "#000000",
        strokeStyle: "#000000",
        font: "10px sans-serif",
        fillRect: (...rect: number[]) => paint(context.fillStyle, { rect }),
        strokeRect: () => paint(context.strokeStyle),
        fillText: (text: string) => paint(context.fillStyle, { text }),
        measureText: (text: string) => ({ width: text.length * glyphWidth }),
        scale: () => {},
    }
    return context
}

const resize = (width: number, height: number) => {
    Object.defineProperty(host, "clientWidth", { configurable: true, value: width })
    Object.defineProperty(host, "clientHeight", { configurable: true, value: height })
    resizeObservers.forEach((observer) => observer.notify())
}
// MutationObserver の通知は非同期に届く
const settle = () => new Promise((resolve) => setTimeout(resolve))

beforeEach(() => {
    glyphWidth = 14
    html.dataset.theme = "dark"
    document.body.innerHTML = "<section><div></div></section>"
    host = document.body.querySelector("div")!
    resize(800, 400)
    Object.defineProperty(document, "fonts", { configurable: true, value: new EventTarget() })
    vi.stubGlobal("devicePixelRatio", 3)
    vi.stubGlobal("requestAnimationFrame", vi.fn())
    vi.stubGlobal(
        "ResizeObserver",
        class {
            constructor(readonly notify: () => void) {}
            observe = () => void resizeObservers.add(this)
            disconnect = () => void resizeObservers.delete(this)
        }
    )
    // jsdom に頼らず、いちばん近い data-theme の色を返す
    vi.stubGlobal("getComputedStyle", (element: HTMLElement) => ({
        fontFamily: element === host ? "HostFont" : "OtherFont",
        getPropertyValue: (name: string) =>
            colorIn(element.closest<HTMLElement>("[data-theme]")!.dataset.theme as Theme, name),
    }))
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
        return fakeContext(this) as never
    })
})

afterEach(() => {
    opened.forEach((walk) => walk.dispose())
    opened.clear()
    resizeObservers.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

const optionsOf = async (id: FloorId, overrides: Partial<SceneOptions> = {}): Promise<SceneOptions> => {
    const layout = layoutFloor(findFloor(id), (await getEntries()).filter((entry) => entry.floor === id))
    const world = buildWorld(layout)
    const center = { x: layout.building.w / 2, y: layout.building.h / 2 }
    return { model: buildModel(layout, world), start: world.start, center, viewLength: 1000, ...overrides }
}

// 調べる物と家具も置いた階
const furnishedOf = async (id: FloorId) => {
    const entries = (await getEntries()).filter((entry) => entry.floor === id)
    const layout = layoutFloor(findFloor(id), entries)
    const props = buildProps(layout, entries)
    const furniture = buildFurniture(layout, props)
    const items = { boxes: itemBoxes(props, furniture), propLabels: propLabels(props) }
    return { furniture, options: await optionsOf(id, { model: buildModel(layout, buildWorld(layout), items) }) }
}

function draw(options: SceneOptions) {
    const walk = createScene(host, options)
    opened.add(walk)
    const renderer = renderers.at(-1)!
    return { walk, renderer, ...renderer.frames.at(-1)! }
}

function partsOf(scene: THREE.Scene) {
    const objects: THREE.Object3D[] = []
    scene.traverse((object) => void objects.push(object))
    const meshes = objects.filter((object): object is Drawn => object instanceof THREE.Mesh)
    const boxes = meshes.filter(({ material }) => !material.transparent)
    return {
        fixed: boxes.filter(({ parent }) => parent === scene),
        climber: boxes.filter(({ parent }) => parent !== scene),
        shadows: meshes.filter(({ material }) => material.transparent),
        labels: objects.filter((object): object is THREE.Sprite => object instanceof THREE.Sprite),
    }
}

const paintsOf = (map: THREE.Texture | null) => paints.get(map!.image as HTMLCanvasElement) ?? []
const sorted = (values: string[]) => [...new Set(values)].sort()
const stylesOf = (map: THREE.Texture | null) => sorted(paintsOf(map).map(({ style }) => style))
const colorsOf = ({ material: { map, color } }: Drawn): string[] => {
    if (!map) return [`#${color.getHexString()}`]
    expect([color.getHexString(), map.colorSpace]).toEqual(["ffffff", THREE.SRGBColorSpace])
    return stylesOf(map)
}

const describeBox = (corners: THREE.Vector3[], colors: string[]) => {
    const { min, max } = new THREE.Box3().setFromPoints(corners)
    return [...min, ...max].map((value) => (Math.round(value * 100) / 100 + 0).toFixed(2)).concat(colors).join(" ")
}
const VERTICES_PER_BOX = 24
const drawnBoxes = (meshes: Drawn[]) =>
    meshes
        .flatMap((mesh) => {
            const position = mesh.geometry.getAttribute("position")
            const vertex = (_: unknown, i: number) =>
                new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
            const vertices = Array.from({ length: position.count }, vertex)
            return Array.from({ length: position.count / VERTICES_PER_BOX }, (_, i) =>
                describeBox(vertices.slice(i * VERTICES_PER_BOX, (i + 1) * VERTICES_PER_BOX), colorsOf(mesh))
            )
        })
        .sort()
const expectedBoxes = (boxes: readonly Box[], theme: Theme, place = (point: Point) => point) =>
    boxes
        .map((box) => {
            const { rect, bottom, height } = box
            const [a, b] = [place(rect), place({ x: rect.x + rect.w, y: rect.y + rect.h })]
            const corners = [new THREE.Vector3(a.x, bottom, a.y), new THREE.Vector3(b.x, bottom + height, b.y)]
            const names = box.pattern === "plain" ? [box.color] : [box.color, box.jointColor]
            return describeBox(corners, sorted(names.map((name) => colorIn(theme, name))))
        })
        .sort()

const climberBoxes = ({ climber }: Model): Box[] => [...climber.legs, ...climber.body]
// 足元の中心が原点で +y を向く形を、position に立って facing を向く所へ移す
const placeAt = (position: Point, facing: Point) => ({ x, y }: Point) => ({
    x: position.x + x * facing.y + y * facing.x,
    y: position.y - x * facing.x + y * facing.y,
})

const toScreen = (camera: THREE.Camera, position: THREE.Vector3) => {
    const { x, y } = position.clone().project(camera)
    return { x: (x * host.clientWidth) / 2, y: (-y * host.clientHeight) / 2 }
}
const labelSizes = ({ scene, camera }: Frame) =>
    partsOf(scene).labels.map(({ position, scale }) => {
        const [right, up] = [0, 1].map((column) => new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, column))
        const from = toScreen(camera, position)
        const to = toScreen(camera, position.clone().addScaledVector(right, scale.x).addScaledVector(up, scale.y))
        return { width: to.x - from.x, height: from.y - to.y }
    })

describe("boxes", () => {
    it.each(FLOOR_IDS)("draws every fixed box of %s in its place and colors with at most 40 meshes", async (id) => {
        const options = await optionsOf(id)
        const { scene, camera } = draw(options)
        const { fixed } = partsOf(scene)
        expect(drawnBoxes(fixed)).toEqual(expectedBoxes(options.model.boxes, "dark"))
        expect(fixed.length).toBeLessThanOrEqual(40)
        // 奥行きがカメラの範囲から出ると、描いても切れる
        const { min, max } = new THREE.Box3().setFromObject(scene)
        for (const corner of [min, max]) expect(Math.abs(corner.project(camera).z)).toBeLessThan(1)
    })

    it.each(FLOOR_IDS)("stands the climber of %s on a shadow at the start, facing the start direction", async (id) => {
        const options = await optionsOf(id)
        const { position, facing } = options.start
        const { climber, shadows } = partsOf(draw(options).scene)
        expect(drawnBoxes(climber)).toEqual(expectedBoxes(climberBoxes(options.model), "dark", placeAt(position, facing)))

        expect(shadows.map((shadow) => [...colorsOf(shadow), shadow.material.opacity])).toEqual([["#000000", 0.25]])
        const { min, max } = new THREE.Box3().setFromObject(shadows[0])
        expect(max.x - min.x).toBeCloseTo(20, 0)
        expect((max.x + min.x) / 2).toBeCloseTo(position.x, 0)
        expect(min.y).toBeGreaterThan(0.5) // 廊下の上面より下では見えない
    })

    it.each(FLOOR_IDS)("draws the props and the furniture of %s too with at most 40 meshes", async (id) => {
        const { options } = await furnishedOf(id)
        const { fixed } = partsOf(draw(options).scene)
        expect(drawnBoxes(fixed)).toEqual(expectedBoxes(options.model.boxes, "dark"))
        expect(fixed.length).toBeLessThanOrEqual(40)
    })

    it.each(FLOOR_IDS)("keeps the shadow of the climber above everything to walk on at %s", async (id) => {
        const { furniture, options } = await furnishedOf(id)
        const carpets = furniture.filter(({ kind }) => ["rug", "runner", "mat"].includes(kind))
        expect(carpets).not.toEqual([])
        const tops = itemBoxes([], carpets).map(({ bottom, height }) => bottom + height)
        const [shadow] = partsOf(draw(options).scene).shadows
        expect(new THREE.Box3().setFromObject(shadow).min.y).toBeGreaterThan(Math.max(...tops))
    })

    // 目地の 1 周期の 4 倍を 0.5 ごとに見て、目地の色の割合を確かめる
    const [DOWN, BACK] = [[0, -1, 0], [0, 0, -1]]
    it.each<[string, string, number, (offset: number) => number[], number[], number[]]>([
        ["planks across the floor", "wood-joint", 96, (x) => [200 + x, 60, 100], DOWN, [2 / 24]],
        ["planks along the floor", "wood-joint", 96, (y) => [210, 60, 60 + y], DOWN, [0, 1]], // 前後の線なので、どこでも同じ色
        ["the side of the floor", "wood-joint", 96, (x) => [200 + x, -2.5, 900], BACK, [0]],
        ["logs up the wall", "wood-shade", 56, (height) => [210, 2 + height, 50], BACK, [1 / 8]],
        ["logs along the wall", "wood-shade", 56, (x) => [200 + x, 30, 50], BACK, [0, 1]],
        ["the top of the wall", "wood-shade", 56, (x) => [200 + x, 90, 0], DOWN, [0]],
    ])("shows the joints of %s", async (_, joint, length, from, direction, shares) => {
        const { fixed } = partsOf(draw(await optionsOf("2f")).scene)
        const colors = Array.from({ length: length * 2 }, (_, i) => {
            const ray = new THREE.Raycaster(new THREE.Vector3(...from(i / 2 + 0.25)), new THREE.Vector3(...direction))
            const [{ object, uv }] = ray.intersectObjects<Drawn>(fixed)
            const map = object.material.map!
            map.updateMatrix()
            const { width, height } = map.image as HTMLCanvasElement
            const { x, y } = map.transformUv(uv!.clone()).multiply(new THREE.Vector2(width, height))
            const covers = ({ rect: [left, top, w, h] = [0, 0, 0, 0] }: Paint) => x >= left && x < left + w && y >= top && y < top + h
            return paintsOf(map).findLast(covers)!.style
        })
        const share = colors.filter((color) => color === colorIn("dark", `--ds-map-${joint}`)).length / colors.length
        expect(shares.some((expected) => Math.abs(share - expected) < 0.02), `${share}`).toBe(true)
    })
})

describe("view", () => {
    it.each([
        [800, 400, WALK_VIEW_LENGTH],
        [300, 600, WALK_VIEW_LENGTH],
        [300, 600, 1000],
    ])("projects like the map of the guide with the view length in the short side (%i x %i, %i)", async (width, height, viewLength) => {
        expect(WALK_VIEW_LENGTH).toBe(350)
        resize(width, height)
        const center = { x: 300, y: 200 }
        const { camera } = draw(await optionsOf("2f", { center, viewLength }))
        const screen = (x: number, y: number, up = 0) => toScreen(camera, new THREE.Vector3(x, up, y))
        const pixels = Math.min(width, height) / viewLength

        const origin = projectTopDown(center)
        for (const point of [center, { x: 0, y: 520 }, { x: 760, y: 100 }]) {
            const flat = projectTopDown(point)
            expect(screen(point.x, point.y).x).toBeCloseTo((flat.x - origin.x) * pixels, 3)
            expect(screen(point.x, point.y).y).toBeCloseTo((flat.y - origin.y) * pixels, 3)
        }
        expect([screen(400, 200).x > 0, screen(400, 200).y > 0]).toEqual([true, true]) // x は右下へ
        expect([screen(300, 300).x < 0, screen(300, 300).y > 0]).toEqual([true, true]) // y は左下へ
        expect(screen(300, 200, 100).y).toBeCloseTo(-100 * Math.cos(Math.PI / 6) * pixels, 3)
    })
})

describe("theme", () => {
    const look = (scene: THREE.Scene) => {
        const { fixed, climber, labels } = partsOf(scene)
        const background = `#${(scene.background as THREE.Color).getHexString()}`
        const labelColors = labels.map(({ material }) => stylesOf(material.map))
        return { background, boxes: drawnBoxes(fixed), climber: sorted(climber.flatMap(colorsOf)), labelColors }
    }
    const expectedLook = ({ model }: SceneOptions, theme: Theme) => ({
        background: colorIn(theme, "--ds-bg"),
        boxes: expectedBoxes(model.boxes, theme),
        climber: sorted(climberBoxes(model).map(({ color }) => colorIn(theme, color))),
        labelColors: model.labels.map(() => sorted([colorIn(theme, "--ds-bg"), colorIn(theme, "--ds-fg")])),
    })

    // section は、html のテーマ（dark）と違う枠の中に描く場合
    it.each(["html", "section"])("follows data-theme of %s and repaints the same scene when it changes", async (selector) => {
        const themed = document.querySelector<HTMLElement>(selector)!
        themed.dataset.theme = "light"
        const options = await optionsOf("1f")
        const { renderer, scene } = draw(options)
        expect(look(scene)).toEqual(expectedLook(options, "light"))

        const maps = () => [...partsOf(scene).fixed, ...partsOf(scene).labels].flatMap(({ material: { map } }) => map ?? [])
        const uploaded = new Map(maps().map((map) => [map, map.version]))
        paints.clear()
        themed.dataset.theme = "dark"
        await settle()

        expect(renderer.frames.map((frame) => frame.scene)).toEqual([scene, scene])
        expect(look(scene)).toEqual(expectedLook(options, "dark"))
        for (const map of maps()) expect(map.version).toBeGreaterThan(uploaded.get(map) ?? 0)
    })
})

describe("labels", () => {
    it.each(FLOOR_IDS)("puts the name of each room of %s over its door, in front of everything", async (id) => {
        const options = await optionsOf(id)
        const { labels, fixed, climber, shadows } = partsOf(draw(options).scene)
        const shown = labels.map(({ position, material }) => {
            const { text, font } = paintsOf(material.map).find((paint) => paint.text !== undefined)!
            expect(font).toContain("HostFont")
            return { text, position: [...position] }
        })
        expect(shown).toEqual(options.model.labels.map(({ text, position: { x, y } }) => ({ text, position: [x, 34, y] })))

        const behind = Math.max(...[...fixed, ...climber, ...shadows].map(({ renderOrder }) => renderOrder))
        expect(labels.filter(({ material, renderOrder }) => material.depthTest || renderOrder <= behind)).toEqual([])
    })

    it.each(FLOOR_IDS)("puts the labels of the props of %s in their own colors, in front of everything", async (id) => {
        const { options } = await furnishedOf(id)
        const { model } = options
        const { labels } = partsOf(draw(options).scene)
        const shown = labels.map(({ position, material: { map } }) => {
            const { text, font, style } = paintsOf(map).find((paint) => paint.text !== undefined)!
            return { text, font, style, ground: paintsOf(map).find(({ rect }) => rect)!.style, position: [...position] }
        })
        const expected = (label: Label, altitude: number, ground: string, style: string) => ({
            text: label.text,
            font: shown[0].font, // 部屋の札と物の札で同じ
            style: colorIn("dark", style),
            ground: colorIn("dark", ground),
            position: [label.position.x, altitude, label.position.y],
        })
        const rooms = model.labels.map((label) => expected(label, 34, "--ds-bg", "--ds-fg"))
        const props = model.propLabels.map((label) => expected(label, label.altitude, "--ds-accent", "--ds-on-accent"))
        expect(shown).toHaveLength(rooms.length + props.length)
        expect(shown).toEqual(expect.arrayContaining([...rooms, ...props]))
        expect(labels.filter(({ material, renderOrder }) => material.depthTest || renderOrder <= 0)).toEqual([])
    })

    it("keeps the size of the labels on the screen at any zoom and any screen size", async () => {
        const { options } = await furnishedOf("2f")
        const near = draw({ ...options, viewLength: WALK_VIEW_LENGTH })
        const far = draw({ ...options, viewLength: 1000 })
        const before = labelSizes(far)
        expect(before).toHaveLength(options.model.labels.length + options.model.propLabels.length)
        const expectSame = (frame: Frame) =>
            labelSizes(frame).forEach(({ width, height }, i) => {
                expect(height).toBeCloseTo(22, 3)
                expect(width).toBeCloseTo(before[i].width, 3)
            })
        expectSame(far)
        expectSame(near)
        resize(300, 600)
        expectSame(far)
    })
})

describe("drawing and disposing", () => {
    it("draws only at the start and when the size, the theme or the fonts change", async () => {
        const { renderer, ...frame } = draw(await optionsOf("1f"))
        const framesAfter = async (change: () => void) => {
            const before = renderer.frames.length
            change()
            await settle()
            return renderer.frames.length - before
        }
        expect(renderer.frames).toHaveLength(1)
        expect(renderer.setPixelRatio).toHaveBeenLastCalledWith(2)
        expect(host.contains(renderer.domElement)).toBe(true)
        // ResizeObserver は、見始めたときにも同じ大きさを知らせる
        expect(await framesAfter(() => resize(800, 400))).toBe(0)
        expect(await framesAfter(() => html.classList.toggle("other"))).toBe(0)
        expect(await framesAfter(() => resize(600, 500))).toBe(1)
        expect(renderer.setSize.mock.lastCall!.slice(0, 2)).toEqual([600, 500])
        expect(await framesAfter(() => (html.dataset.theme = "light"))).toBe(1)

        const [{ width }] = labelSizes(frame)
        glyphWidth = 28
        expect(await framesAfter(() => document.fonts.dispatchEvent(new Event("loadingdone")))).toBe(1)
        expect(labelSizes(frame)[0].width).toBeGreaterThan(width)
        expect(requestAnimationFrame).not.toHaveBeenCalled()
    })

    it("releases everything and never draws again after dispose", async () => {
        const { walk, renderer } = draw(await optionsOf("1f"))
        // 塗り直しで入れ替わったものも残さない
        html.dataset.theme = "light"
        await settle()
        expect(renderer.live.size).toBeGreaterThan(0)
        const drawn = renderer.frames.length

        opened.delete(walk)
        walk.dispose()
        expect([renderer.live.size, host.childElementCount, resizeObservers.size]).toEqual([0, 0, 0])
        expect(renderer.dispose).toHaveBeenCalled()
        // 呼ばないと、階を切り替えるたびに WebGL の context がたまる
        expect(renderer.forceContextLoss).toHaveBeenCalled()

        document.fonts.dispatchEvent(new Event("loadingdone"))
        html.dataset.theme = "dark"
        await settle()
        expect(renderer.frames).toHaveLength(drawn)
    })

    it("leaves nothing behind when the first drawing fails", async () => {
        const options = await optionsOf("1f")
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
        expect(() => createScene(host, options)).toThrow()
        const renderer = renderers.at(-1)!
        expect(renderer.dispose).toHaveBeenCalled()
        expect(renderer.forceContextLoss).toHaveBeenCalled()
        expect([host.childElementCount, resizeObservers.size]).toEqual([0, 0])
    })
})

describe("walking", () => {
    type Pose = Parameters<WalkScene["show"]>[0]
    const HERE: Point = { x: 300, y: 260 }
    const AWAY: Point = { x: 100, y: 260 }
    const setUpWalk = async (change: (model: Model) => Model = (model) => model) => {
        const { options } = await furnishedOf("1f")
        const frame = draw({ ...options, model: change(options.model), viewLength: WALK_VIEW_LENGTH, walking: true })
        const show = (pose: Partial<Pose> = {}) =>
            frame.walk.show({ position: HERE, facing: { x: 1, y: 0 }, swing: 0, camera: HERE, mark: null, ...pose })
        const pickAt = (x: number, up: number, y: number) => {
            const at = toScreen(frame.camera, new THREE.Vector3(x, up, y))
            return frame.walk.pick(10 + 400 + at.x, 20 + 200 + at.y)
        }
        return { ...frame, options, show, pickAt }
    }
    const isGhost = ({ material }: Drawn) => material.depthFunc === THREE.GreaterDepth
    const isLit = ({ material }: Drawn) => material instanceof THREE.MeshLambertMaterial
    const solidClimber = (scene: THREE.Scene) => partsOf(scene).climber.filter(isLit)
    const ghostsOf = (scene: THREE.Scene) => {
        const ghosts: Drawn[] = []
        scene.traverse((object) => void (object instanceof THREE.Mesh && isGhost(object) && ghosts.push(object)))
        return ghosts
    }
    // 目的地の印は、見えている物のうち半径 9 の輪
    const marksOf = (scene: THREE.Scene) => {
        const marks: Drawn[] = []
        scene.traverseVisible((object) => {
            if (!(object instanceof THREE.Mesh)) return
            const box = new THREE.Box3().setFromObject(object)
            const { x, y, z } = box.getSize(new THREE.Vector3())
            if (Math.abs(x - 18) < 0.2 && Math.abs(z - 18) < 0.2 && y < 0.1) marks.push(object as Drawn)
        })
        return marks
    }

    beforeEach(() => {
        const box = { left: 10, top: 20, x: 10, y: 20, width: 800, height: 400, right: 810, bottom: 420, toJSON: () => ({}) }
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(box)
    })

    it("moves the climber and the camera, and draws once each time", async () => {
        const { scene, camera, options, renderer, show } = await setUpWalk()
        const before = renderer.frames.length
        show({ position: AWAY, camera: { x: 150, y: 270 } })
        expect(renderer.frames).toHaveLength(before + 1)
        expect(drawnBoxes(solidClimber(scene))).toEqual(expectedBoxes(climberBoxes(options.model), "dark", placeAt(AWAY, { x: 1, y: 0 })))
        const { x, y } = toScreen(camera, new THREE.Vector3(150, 0, 270))
        expect([x, y].map(Math.abs).every((offset) => offset < 1e-6)).toBe(true)
    })

    it("swings the legs the opposite ways from their tops and puts them back", async () => {
        const { scene, options, show } = await setUpWalk()
        const centers = () =>
            solidClimber(scene)
                .filter((mesh) => colorsOf(mesh)[0] === colorIn("dark", "--ds-map-wood-shade"))
                .map((leg) => new THREE.Box3().setFromObject(leg, true).getCenter(new THREE.Vector3()))
        show({ facing: { x: 0, y: 1 }, swing: 0.6 })
        const legs = centers()
        expect(legs).toHaveLength(2)
        // 高さ 16 を軸に回ると、真ん中（8 下）は前後に 8 sin、上に 8 - 8 cos 動く
        const forward = legs.map(({ z }) => z - HERE.y).sort((a, b) => a - b)
        expect(forward[0]).toBeCloseTo(-8 * Math.sin(0.6), 3)
        expect(forward[1]).toBeCloseTo(8 * Math.sin(0.6), 3)
        for (const { y } of legs) expect(y).toBeCloseTo(16 - 8 * Math.cos(0.6), 3)

        show({ swing: 0 })
        expect(drawnBoxes(solidClimber(scene))).toEqual(expectedBoxes(climberBoxes(options.model), "dark", placeAt(HERE, { x: 1, y: 0 })))
    })

    it("shows only the hidden part of the climber as a silhouette in one color", async () => {
        const { scene, options, renderer, show } = await setUpWalk()
        show()
        const ghosts = ghostsOf(scene)
        const silhouette = climberBoxes(options.model).map((box): Box => ({ ...box, pattern: "plain", color: "--ds-accent" }))
        expect(drawnBoxes(ghosts)).toEqual(expectedBoxes(silhouette, "dark", placeAt(HERE, { x: 1, y: 0 })))
        for (const { material } of ghosts) {
            expect(material).toBeInstanceOf(THREE.MeshBasicMaterial)
            expect(material).toMatchObject({ depthTest: true, depthWrite: false })
            // 敷物（上面 3.2）に埋まる足の裏は出さない
            const [plane, ...others] = material.clippingPlanes!
            expect([plane.distanceToPoint(new THREE.Vector3(0, 3.2, 0)) < 0, others]).toEqual([true, []])
        }
        expect(renderer.localClippingEnabled).toBe(true)
        // three は、透ける物を透けない物の後に描き、その中では renderOrder の順に描く
        const orders = (objects: (Drawn | THREE.Sprite)[]) => objects.map(({ material, renderOrder }) => (material.transparent ? 1000 : 0) + renderOrder)
        const { fixed, labels } = partsOf(scene)
        const [boxes, hidden, climber, names] = [fixed.filter(isLit), ghosts, solidClimber(scene), labels].map(orders)
        expect(Math.max(...boxes)).toBeLessThan(Math.min(...hidden))
        expect(Math.max(...hidden)).toBeLessThan(Math.min(...climber))
        expect(Math.max(...climber)).toBeLessThan(Math.min(...names))
        expect(ghostsOf(draw(options).scene)).toEqual([]) // 動かない絵には要らない
    })

    it("marks the destination above the rugs until it is taken away", async () => {
        const { scene, show } = await setUpWalk()
        show()
        expect(marksOf(scene)).toEqual([])
        show({ mark: AWAY })
        const [mark, ...others] = marksOf(scene)
        expect(others).toEqual([])
        const { x, y, z } = new THREE.Box3().setFromObject(mark).getCenter(new THREE.Vector3())
        expect([x, z]).toEqual([expect.closeTo(AWAY.x, 1), expect.closeTo(AWAY.y, 1)])
        expect(y).toBeGreaterThan(3.2)
        // 家具の陰でも見え、登山者よりは後ろになる
        expect(mark.material.depthTest).toBe(false)
        expect(mark.renderOrder).toBeLessThan(Math.min(...solidClimber(scene).map(({ renderOrder }) => renderOrder)))
        expect(colorsOf(mark)).toEqual([colorIn("dark", "--ds-accent")])
        const position = mark.geometry.getAttribute("position")
        const radii = Array.from({ length: position.count }, (_, i) => {
            const vertex = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mark.matrixWorld)
            return Math.hypot(vertex.x - AWAY.x, vertex.z - AWAY.y)
        })
        expect([Math.min(...radii), Math.max(...radii)]).toEqual([expect.closeTo(6, 3), expect.closeTo(9, 3)])
        show()
        expect(marksOf(scene)).toEqual([])
    })

    it("fades a label only while the climber overlaps it on the screen", async () => {
        const { scene, show } = await setUpWalk()
        for (const { position: { x, y: up, z }, scale, material } of partsOf(scene).labels) {
            // 高さ 20 の体が札と重なって見える床の点。across は画面の右へずらす長さ
            const behind = ((up - 20) * Math.sqrt(3)) / Math.SQRT2
            const opacityAt = (across: number) => {
                const [right, camera] = [across / Math.SQRT2, { x, y: z }]
                show({ position: { x: x - behind + right, y: z - behind - right }, camera })
                return material.opacity
            }
            const half = scale.x / 2
            expect([half + 24, half - 1, 0, half + 24].map(opacityAt)).toEqual([1, 0.25, 0.25, 1])
        }
    })

    it("picks the first surface, the props by their labels, and the ground outside", async () => {
        const { options, pickAt, show } = await setUpWalk()
        show()
        const expectNear = (point: Point, x: number, y: number) => expect([point.x, point.y]).toEqual([expect.closeTo(x, 2), expect.closeTo(y, 2)])
        expectNear(pickAt(200, 7, 233), 200, 233) // 低い壁の廊下側の面
        expectNear(pickAt(345, 25, 115), 345, 115) // 机の上の、机の札にかからない所
        expectNear(pickAt(900, 0, 300), 900, 300)
        for (const { position: { x, y }, altitude } of options.model.propLabels) expectNear(pickAt(x, altitude, y), x, y)
    })

    it("picks through the climber, the mark and the labels of the rooms", async () => {
        const { options, pickAt, show } = await setUpWalk()
        const targets = [[HERE.x, 20, HERE.y], [HERE.x + 7.5, 3.6, HERE.y], ...options.model.labels.map(({ position }) => [position.x, 34, position.y])]
        show({ mark: HERE })
        const picked = targets.map(([x, up, y]) => pickAt(x, up, y))
        const bare = await setUpWalk((model) => ({ ...model, labels: [] }))
        bare.show({ position: { x: 5000, y: 5000 } })
        expect(picked).toEqual(targets.map(([x, up, y]) => bare.pickAt(x, up, y)))
    })

    it("draws again when the lost context comes back, but not after dispose", async () => {
        const { renderer, walk } = await setUpWalk()
        const [before, resized] = [renderer.frames.length, renderer.setSize.mock.calls.length]
        const restore = () => ["webglcontextlost", "webglcontextrestored"].forEach((type) => renderer.domElement.dispatchEvent(new Event(type)))
        restore()
        expect(renderer.frames).toHaveLength(before + 1)
        expect(renderer.setSize.mock.calls.length).toBeGreaterThan(resized)

        opened.delete(walk)
        walk.dispose()
        restore()
        expect([renderer.frames.length, renderer.live.size]).toEqual([before + 1, 0])
    })
})
