// lib/walk/model.ts の箱の一覧を three で描く。three を import するのはこのフォルダーだけにする。
// three の座標は、layout の x を x、y を z、高さを y にする。

import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

import type { Point } from "@/lib/building/layout"
import { insideRoomLabel, type Box, type ColorToken, type Model, type PropLabel } from "@/lib/walk/model"
import type { World } from "@/lib/walk/world"

export const WALK_VIEW_LENGTH = 350 // RPG 表示で、画面の短い辺に入る長さ

export interface SceneOptions {
    model: Model
    start: World["start"]
    center: Point
    viewLength: number // 画面の短い辺に入る長さ
    walking?: boolean // 歩くときは、影絵と目的地の印を作り、札を薄くする
}

export interface Pose {
    position: Point
    facing: Point
    swing: number // 脚の角度
    camera: Point // 画面の中央に来る点
    mark: Point | null // 目的地
    eye: { height: number; pitch: number } | null // 一人称の目。null は斜め上から
}

export interface WalkScene {
    show(pose: Pose): void
    pick(clientX: number, clientY: number): Point | null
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
const FIELD_OF_VIEW = { wide: 66, tall: 82 } // 一人称の縦の画角
const EYE_RANGE = { near: 1, far: 1500 }
const INSIDE_LABEL = { perDistance: 0.04, min: 1.2, max: 9 } // 一人称の札の高さ

const HIP_HEIGHT = 16 // 脚の上端。ここを軸に振る
// 影絵と印は、動かない箱より後、登山者より前に描く。影絵は隠れた所だけに出る。札は最後
const ORDER = { silhouette: 1, mark: 1, climber: 2, label: 3 }
const MARK = { inner: 6, outer: 9, height: 3.6 } // 敷物の上面（3.2）より上
const FADED_OPACITY = 0.25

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

function climberOf({ legs, body }: Model["climber"], painters: Painter[]) {
    const limbs = legs.map((leg) => {
        const meshes = boxMeshes([leg], painters)
        meshes.forEach((mesh) => mesh.geometry.translate(0, -HIP_HEIGHT, 0))
        const limb = new THREE.Group().add(...meshes)
        limb.position.y = HIP_HEIGHT
        return limb
    })
    const group = new THREE.Group().add(...boxMeshes(body, painters), ...limbs)
    const parts: THREE.Mesh[] = []
    group.traverse((object) => void (object instanceof THREE.Mesh && parts.push(object)))
    parts.forEach((part) => (part.renderOrder = ORDER.climber))
    const bounds = new THREE.Box3().setFromObject(group) // 原点に立っている間に測る
    const shadow = new THREE.Mesh(
        new THREE.CircleGeometry(SHADOW_RADIUS, 32).rotateX(-Math.PI / 2).translate(0, SHADOW_HEIGHT, 0),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: SHADOW_OPACITY, depthWrite: false })
    )
    group.add(shadow)
    return { group, limbs, parts, bounds }
}

// 家具や壁に隠れた部分だけが見える 1 色の形と、目的地の印
function walkingParts(
    parts: readonly THREE.Mesh[],
    painters: Painter[]
): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    const silhouette = new THREE.MeshBasicMaterial({
        depthFunc: THREE.GreaterDepth,
        depthWrite: false,
        // 敷物に埋まる足の裏は、隠れた所とみなさない
        clippingPlanes: [new THREE.Plane(new THREE.Vector3(0, 1, 0), -MARK.height)],
    })
    for (const part of parts) {
        const ghost = new THREE.Mesh(part.geometry, silhouette)
        ghost.renderOrder = ORDER.silhouette
        part.add(ghost)
    }
    const mark = new THREE.Mesh(
        new THREE.RingGeometry(MARK.inner, MARK.outer, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ depthTest: false }) // 家具の陰でも、どこへ向かうかが分かるようにする
    )
    mark.renderOrder = ORDER.mark
    mark.visible = false
    painters.push((style) => {
        const accent = colorOf(style, "--ds-accent")
        silhouette.color.set(accent)
        mark.material.color.set(accent)
    })
    return mark
}

function place(group: THREE.Group, { x, y }: Point, facing: Point) {
    group.position.set(x, 0, y)
    group.rotation.y = Math.atan2(facing.x, facing.y) // 箱の一覧は +y を向く
}

function labelSprite(
    text: string,
    colors: LabelColors,
    pixelRatio: number,
    painters: Painter[]
) {
    const canvas = document.createElement("canvas")
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    // 斜め上からは壁や扉に隠れないように、奥行きを比べずに最後に描く
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }))
    sprite.renderOrder = ORDER.label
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

function lookFrom(camera: THREE.OrthographicCamera, { x, y }: Point) {
    const flat = Math.cos(ELEVATION) * CAMERA_DISTANCE
    camera.position.set(
        x + flat * Math.sin(AZIMUTH),
        Math.sin(ELEVATION) * CAMERA_DISTANCE,
        y + flat * Math.cos(AZIMUTH)
    )
    camera.lookAt(x, 0, y)
}

/** host いっぱいの canvas に描く。WebGL が使えないときは例外を投げる。 */
export function createScene(host: HTMLElement, { model, start, center, viewLength, walking }: SceneOptions): WalkScene {
    const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO)
    const painters: Painter[] = []
    const scene = new THREE.Scene()
    const background = new THREE.Color()
    scene.background = background
    painters.push((style) => background.set(colorOf(style, "--ds-bg")))
    const sun = new THREE.DirectionalLight(0xffffff, SUN_INTENSITY)
    sun.position.set(...SUN_DIRECTION)
    // 札の場所は視点で変わる。inside は一人称で、from は立っている所
    // 札の幅は painter が後で入れるので、写さずに同じ物へ足す
    const labels = [
        ...model.labels.map((label) =>
            Object.assign(labelSprite(label.text, ROOM_LABEL, pixelRatio, painters), {
                above: { ...label, altitude: LABEL_ALTITUDE },
                inside: (from: Point) => insideRoomLabel(label, from),
            })
        ),
        ...model.propLabels.map((label, i) =>
            Object.assign(labelSprite(label.text, PROP_LABEL, pixelRatio, painters), {
                above: label,
                inside: (): PropLabel => model.insidePropLabels[i],
            })
        ),
    ]
    // 視点で入れ替える箱は別の mesh にして、共通の箱は 1 つだけ持つ
    const shared = boxMeshes(model.boxes.filter((box) => !model.lowWalls.includes(box)), painters)
    const lowWalls = boxMeshes(model.lowWalls, painters)
    const highWalls = walking ? boxMeshes(model.highWalls, painters) : []
    const ceiling = walking ? boxMeshes(model.ceiling, painters) : []
    const climber = climberOf(model.climber, painters)
    place(climber.group, start.position, start.facing)
    const mark = walking ? walkingParts(climber.parts, painters) : null
    if (mark) scene.add(mark)
    scene.add(
        new THREE.AmbientLight(0xffffff, AMBIENT_INTENSITY),
        sun,
        ...shared,
        ...lowWalls,
        climber.group,
        ...labels.map(({ sprite }) => sprite)
    )
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, CAMERA_DISTANCE * 2)
    lookFrom(camera, center)
    const eyeCamera = new THREE.PerspectiveCamera(FIELD_OF_VIEW.wide, 1, EYE_RANGE.near, EYE_RANGE.far)
    eyeCamera.rotation.order = "YXZ" // 左右を向いてから上下を向く
    const raycaster = new THREE.Raycaster()
    // 札はカメラの方を向くので、斜めから見ると扉の上の壁に刺さる。部屋の札は奥行きを比べず、真ん中が見えるかで決める
    const roomLabels = labels.slice(0, model.labels.length)
    const propSprites = labels.slice(model.labels.length).map(({ sprite }) => sprite)
    const isInSight = (at: THREE.Vector3) => {
        const way = at.clone().sub(eyeCamera.position)
        raycaster.far = way.length()
        raycaster.set(eyeCamera.position, way.normalize())
        const hidden = raycaster.intersectObjects(highWalls, false).length > 0
        raycaster.far = Infinity
        return !hidden
    }
    let inside = false
    let standing = start.position

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(pixelRatio)
    renderer.localClippingEnabled = true
    renderer.domElement.style.display = "block"
    host.append(renderer.domElement)

    let size = ""
    const sizeOfHost = () => `${host.clientWidth}x${host.clientHeight}`
    // 登山者に重なる札を薄くする。画面の向きにそろえた座標の長方形どうしで比べる
    const fade = (unit: number) => {
        camera.updateMatrixWorld()
        climber.group.updateMatrixWorld()
        const toView = camera.matrixWorldInverse.clone().multiply(climber.group.matrixWorld)
        const { min, max } = climber.bounds.clone().applyMatrix4(toView)
        for (const { sprite } of labels) {
            const { x, y } = sprite.position.clone().applyMatrix4(camera.matrixWorldInverse)
            const [halfWidth, halfHeight] = [sprite.scale.x / 2, (LABEL_HEIGHT * unit) / 2]
            const overlaps = x - halfWidth < max.x && x + halfWidth > min.x && y - halfHeight < max.y && y + halfHeight > min.y
            sprite.material.opacity = overlaps ? FADED_OPACITY : 1
        }
    }
    const draw = () => {
        const { clientWidth: width, clientHeight: height } = host
        const resized = sizeOfHost() !== size
        size = sizeOfHost()
        if (!width || !height) return
        const unit = viewLength / Math.min(width, height) // 画面の 1px あたりの長さ
        if (resized) {
            renderer.setSize(width, height)
            camera.right = (width * unit) / 2
            camera.left = -camera.right
            camera.top = (height * unit) / 2
            camera.bottom = -camera.top
            camera.updateProjectionMatrix()
            eyeCamera.fov = width < height ? FIELD_OF_VIEW.tall : FIELD_OF_VIEW.wide
            eyeCamera.aspect = width / height
            eyeCamera.updateProjectionMatrix()
        }
        for (const { sprite, width, above, inside: within } of labels) {
            const { position, altitude } = inside ? within(standing) : above
            sprite.position.set(position.x, altitude, position.y)
            const { perDistance, min, max } = INSIDE_LABEL
            const tall = () => THREE.MathUtils.clamp(eyeCamera.position.distanceTo(sprite.position) * perDistance, min, max)
            const per = inside ? tall() / LABEL_HEIGHT : unit // 札の 1px あたりの長さ
            sprite.scale.set(width * per, LABEL_HEIGHT * per, 1)
            if (inside) sprite.material.opacity = 1
        }
        for (const { sprite } of roomLabels) sprite.visible = !inside || isInSight(sprite.position)
        if (walking && !inside) fade(unit)
        renderer.render(scene, inside ? eyeCamera : camera)
    }
    const changeView = () => {
        const above = lowWalls
        const within = [...highWalls, ...ceiling]
        for (const mesh of inside ? above : within) scene.remove(mesh)
        for (const mesh of inside ? within : above) scene.add(mesh)
        climber.group.visible = !inside
        // 一人称では、札と印を壁の向こうに透けさせない
        if (mark) mark.material.depthTest = inside
        for (const sprite of propSprites) sprite.material.depthTest = inside
    }
    const repaint = () => {
        const style = getComputedStyle(host)
        painters.forEach((paint) => paint(style))
        draw()
    }
    const release = () => {
        // 外してある mesh も片付ける
        for (const mesh of [...lowWalls, ...highWalls, ...ceiling]) scene.add(mesh)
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
    // context が戻ると描く設定も消えるので、大きさを入れ直して描く
    const restore = () => {
        size = ""
        repaint()
    }
    renderer.domElement.addEventListener("webglcontextrestored", restore)

    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    // 一人称は、描いている物を手前から順に調べる。壁の向こうの札は押せない
    const pickInside = (): THREE.Vector3 | null => {
        const [hit] = raycaster.intersectObjects([...propSprites, ...shared, ...highWalls, ...ceiling], false)
        if (hit) {
            if ((ceiling as THREE.Object3D[]).includes(hit.object)) return null
            return (propSprites as THREE.Object3D[]).includes(hit.object) ? hit.object.position : hit.point
        }
        const floor = raycaster.ray.intersectPlane(ground, new THREE.Vector3())
        // 水平に近い視線が遠くで床と交わる点は、空とみなす
        return floor && floor.distanceTo(raycaster.ray.origin) <= EYE_RANGE.far ? floor : null
    }
    const pickAbove = (): THREE.Vector3 => {
        // 札は最後に描くので、箱より先に調べる。部屋の札・登山者・印は調べないので通り抜ける
        const [label] = raycaster.intersectObjects(propSprites, false)
        const hit = label ? label.object.position : raycaster.intersectObjects([...shared, ...lowWalls], false)[0]?.point
        return hit ?? raycaster.ray.intersectPlane(ground, new THREE.Vector3())!
    }

    return {
        show({ position, facing, swing, camera: center, mark: destination, eye }) {
            standing = position
            if (eye) {
                eyeCamera.position.set(position.x, eye.height, position.y)
                eyeCamera.rotation.set(eye.pitch, Math.atan2(-facing.x, -facing.y), 0) // カメラは -z を向く
            }
            if (inside !== (eye !== null)) {
                inside = eye !== null
                changeView()
            }
            place(climber.group, position, facing)
            climber.limbs.forEach((limb, i) => (limb.rotation.x = i === 0 ? swing : -swing))
            lookFrom(camera, center)
            if (mark) {
                mark.visible = destination !== null
                if (destination) mark.position.set(destination.x, MARK.height, destination.y)
            }
            draw()
        },
        pick(clientX, clientY) {
            const { left, top, width, height } = renderer.domElement.getBoundingClientRect()
            const at = new THREE.Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2)
            scene.updateMatrixWorld()
            camera.updateMatrixWorld()
            eyeCamera.updateMatrixWorld()
            raycaster.setFromCamera(at, inside ? eyeCamera : camera)
            const point = inside ? pickInside() : pickAbove()
            return point && { x: point.x, y: point.z }
        },
        dispose() {
            resizeObserver.disconnect()
            themeObserver.disconnect()
            document.fonts.removeEventListener("loadingdone", repaint)
            renderer.domElement.removeEventListener("webglcontextrestored", restore)
            release()
        },
    }
}
