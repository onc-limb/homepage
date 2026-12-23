// lib/walk/model.ts の箱の一覧を three で描く。three を import するのはこのフォルダーだけにする。
// three の座標は、layout の x を x、y を z、高さを y にする。

import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

import type { Point } from "@/lib/building/layout"
import type { Box, ColorToken, Model, PropLabel } from "@/lib/walk/model"
import type { World } from "@/lib/walk/world"

export const WALK_VIEW_LENGTH = 350 // RPG 表示で、画面の短い辺に入る長さ

export interface SceneOptions {
    model: Model
    start: World["start"]
    center: Point
    viewLength: number // 画面の短い辺に入る長さ
}

export interface WalkScene {
    dispose(): void
}

type Painter = (style: CSSStyleDeclaration) => void

// 模様の 1 周期。先頭の joint の幅だけが目地で、faces の面の UV を axis の座標から決める
// faces は BoxGeometry の面の順（+x, -x, +y, -y, +z, -z）
const PATTERNS = {
    planks: { period: 24, texels: 24, joint: 2, faces: [2], axis: 0 },
    logs: { period: 14, texels: 16, joint: 2, faces: [0, 1, 4, 5], axis: 1 },
}
const VERTICES_PER_FACE = 4
const PLAIN_U = 0.5 // 模様の無い面は、地の色の 1 点を引き伸ばす

const AMBIENT_INTENSITY = 2.2
const SUN_INTENSITY = 1.1
const SUN_DIRECTION = [0.3, 1, 0.6] as const
const SHADOW_RADIUS = 10
const SHADOW_OPACITY = 0.25
const SHADOW_HEIGHT = 4 // 廊下・敷物・マットの上面より下に置くと隠れる
const MAX_PIXEL_RATIO = 2

const ELEVATION = Math.PI / 6
const AZIMUTH = Math.PI / 4
const CAMERA_DISTANCE = 1000

const LABEL_ALTITUDE = 34
const LABEL_HEIGHT = 22 // 画面の上の px
const LABEL_PADDING = 8
const LABEL_FONT_SIZE = 14
type LabelColors = { ground: ColorToken; text: ColorToken }
const ROOM_LABEL: LabelColors = { ground: "--ds-bg", text: "--ds-fg" }
const PROP_LABEL: LabelColors = { ground: "--ds-accent", text: "--ds-on-accent" }

const colorOf = (style: CSSStyleDeclaration, token: ColorToken) => style.getPropertyValue(token).trim()

function boxGeometry({ rect: { x, y, w, h }, bottom, height, pattern }: Box): THREE.BufferGeometry {
    const geometry = new THREE.BoxGeometry(w, height, h).translate(x + w / 2, bottom + height / 2, y + h / 2)
    if (pattern === "plain") return geometry
    // まとめた後も目地の幅がそろうように、箱の大きさではなく layout の長さから UV を決める
    const { period, faces, axis } = PATTERNS[pattern]
    const position = geometry.getAttribute("position")
    const uv = geometry.getAttribute("uv")
    for (let i = 0; i < position.count; i++) {
        const jointed = faces.includes(Math.floor(i / VERTICES_PER_FACE))
        uv.setXY(i, jointed ? position.getComponent(i, axis) / period : PLAIN_U, PLAIN_U)
    }
    return geometry
}

function boxMaterial(surface: Box, painters: Painter[]): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial()
    if (surface.pattern === "plain") {
        painters.push((style) => material.color.set(colorOf(style, surface.color)))
        return material
    }
    const { texels, joint } = PATTERNS[surface.pattern]
    const canvas = document.createElement("canvas")
    canvas.width = texels
    canvas.height = 1
    const texture = new THREE.CanvasTexture(canvas)
    texture.wrapS = THREE.RepeatWrapping
    texture.colorSpace = THREE.SRGBColorSpace
    material.map = texture
    painters.push((style) => {
        const context = canvas.getContext("2d")!
        context.fillStyle = colorOf(style, surface.color)
        context.fillRect(0, 0, texels, 1)
        context.fillStyle = colorOf(style, surface.jointColor)
        context.fillRect(0, 0, joint, 1)
        texture.needsUpdate = true
    })
    return material
}

// 色・模様・目地の色が同じ箱を 1 つの mesh にまとめる
function boxMeshes(boxes: readonly Box[], painters: Painter[]): THREE.Mesh[] {
    const groups = new Map<string, Box[]>()
    for (const box of boxes) {
        const key = [box.color, box.pattern, box.pattern === "plain" ? "" : box.jointColor].join()
        groups.set(key, [...(groups.get(key) ?? []), box])
    }
    return [...groups.values()].map(
        (group) => new THREE.Mesh(mergeGeometries(group.map(boxGeometry)), boxMaterial(group[0], painters))
    )
}

function climberOf(boxes: readonly Box[], { position, facing }: World["start"], painters: Painter[]): THREE.Group {
    const shadow = new THREE.Mesh(
        new THREE.CircleGeometry(SHADOW_RADIUS, 32).rotateX(-Math.PI / 2).translate(0, SHADOW_HEIGHT, 0),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: SHADOW_OPACITY, depthWrite: false })
    )
    const climber = new THREE.Group().add(...boxMeshes(boxes, painters), shadow)
    climber.position.set(position.x, 0, position.y)
    climber.rotation.y = Math.atan2(facing.x, facing.y) // 箱の一覧は +y を向く
    return climber
}

function labelSprite(
    { text, position, altitude }: PropLabel,
    colors: LabelColors,
    pixelRatio: number,
    painters: Painter[]
) {
    const canvas = document.createElement("canvas")
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    // 壁や扉に隠れないように、奥行きを比べずに最後に描く
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }))
    sprite.renderOrder = 1
    sprite.position.set(position.x, altitude, position.y)
    const label = { sprite, width: 0 }
    painters.push((style) => {
        const context = canvas.getContext("2d")!
        const font = `${LABEL_FONT_SIZE}px ${style.fontFamily}`
        context.font = font
        label.width = Math.ceil(context.measureText(text).width) + LABEL_PADDING * 2
        const [width, height] = [label.width * pixelRatio, LABEL_HEIGHT * pixelRatio]
        // GPU の texture は作ったときの大きさのままなので、大きさが変わるときは作り直す
        if (canvas.width !== width || canvas.height !== height) texture.dispose()
        // canvas の大きさを入れると描く設定が戻るので、この後で設定する
        canvas.width = width
        canvas.height = height
        context.scale(pixelRatio, pixelRatio)
        const foreground = colorOf(style, colors.text)
        context.fillStyle = colorOf(style, colors.ground)
        context.fillRect(0, 0, label.width, LABEL_HEIGHT)
        context.strokeStyle = foreground
        context.strokeRect(0.5, 0.5, label.width - 1, LABEL_HEIGHT - 1)
        context.fillStyle = foreground
        context.font = font
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.fillText(text, label.width / 2, LABEL_HEIGHT / 2)
        texture.needsUpdate = true
    })
    return label
}

function cameraAt({ x, y }: Point): THREE.OrthographicCamera {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, CAMERA_DISTANCE * 2)
    const flat = Math.cos(ELEVATION) * CAMERA_DISTANCE
    camera.position.set(
        x + flat * Math.sin(AZIMUTH),
        Math.sin(ELEVATION) * CAMERA_DISTANCE,
        y + flat * Math.cos(AZIMUTH)
    )
    camera.lookAt(x, 0, y)
    return camera
}

/** host いっぱいの canvas に描く。WebGL が使えないときは例外を投げる。 */
export function createScene(host: HTMLElement, { model, start, center, viewLength }: SceneOptions): WalkScene {
    const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO)
    const painters: Painter[] = []
    const scene = new THREE.Scene()
    const background = new THREE.Color()
    scene.background = background
    painters.push((style) => background.set(colorOf(style, "--ds-bg")))
    const sun = new THREE.DirectionalLight(0xffffff, SUN_INTENSITY)
    sun.position.set(...SUN_DIRECTION)
    const labels = [
        ...model.labels.map((label) =>
            labelSprite({ ...label, altitude: LABEL_ALTITUDE }, ROOM_LABEL, pixelRatio, painters)
        ),
        ...model.propLabels.map((label) => labelSprite(label, PROP_LABEL, pixelRatio, painters)),
    ]
    scene.add(
        new THREE.AmbientLight(0xffffff, AMBIENT_INTENSITY),
        sun,
        ...boxMeshes(model.boxes, painters),
        climberOf(model.climber, start, painters),
        ...labels.map(({ sprite }) => sprite)
    )
    const camera = cameraAt(center)

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(pixelRatio)
    renderer.domElement.style.display = "block"
    host.append(renderer.domElement)

    let size = ""
    const sizeOfHost = () => `${host.clientWidth}x${host.clientHeight}`
    const draw = () => {
        const { clientWidth: width, clientHeight: height } = host
        size = sizeOfHost()
        if (!width || !height) return
        const unit = viewLength / Math.min(width, height) // 画面の 1px あたりの長さ
        renderer.setSize(width, height)
        camera.right = (width * unit) / 2
        camera.left = -camera.right
        camera.top = (height * unit) / 2
        camera.bottom = -camera.top
        camera.updateProjectionMatrix()
        for (const { sprite, width } of labels) sprite.scale.set(width * unit, LABEL_HEIGHT * unit, 1)
        renderer.render(scene, camera)
    }
    const repaint = () => {
        const style = getComputedStyle(host)
        painters.forEach((paint) => paint(style))
        draw()
    }
    const release = () => {
        scene.traverse((object) => {
            if (!(object instanceof THREE.Mesh || object instanceof THREE.Sprite)) return
            // Sprite の geometry は three が全体で共有する
            if (object instanceof THREE.Mesh) object.geometry.dispose()
            object.material.map?.dispose()
            object.material.dispose()
        })
        renderer.dispose()
        renderer.forceContextLoss()
        renderer.domElement.remove()
    }
    try {
        repaint()
    } catch (error) {
        // 呼んだ側は dispose を受け取れないので、ここで片付ける
        release()
        throw error
    }

    // ResizeObserver は見始めたときにも知らせるので、同じ大きさなら描かない
    const resizeObserver = new ResizeObserver(() => {
        if (sizeOfHost() !== size) draw()
    })
    resizeObserver.observe(host)
    const themeObserver = new MutationObserver(repaint)
    for (let element: HTMLElement | null = host; element; element = element.parentElement) {
        themeObserver.observe(element, { attributeFilter: ["data-theme"] })
    }
    document.fonts.addEventListener("loadingdone", repaint)

    return {
        dispose() {
            resizeObserver.disconnect()
            themeObserver.disconnect()
            document.fonts.removeEventListener("loadingdone", repaint)
            release()
        },
    }
}
