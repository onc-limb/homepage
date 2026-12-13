/**
 * portfolio-site 専用の構成図。構造データは schema に無いため、このサイトの
 * 今の構成だけをここに書く。他のプロジェクトには表示されない。
 * 描くのは、リポジトリから確かめられるものだけ（根拠）:
 *  - Next.js 16 / React 19 を OpenNext で Cloudflare Workers に載せる: service/wrangler.jsonc・open-next.config.ts・package.json
 *  - main へのマージで Workers Builds がデプロイする: README.md
 *  - DB は libSQL（本番は Turso）を drizzle で扱う: service/lib/db/
 *  - 問い合わせの通知は Slack の Webhook とメール送信（send_email のバインディング）: service/lib/notify/
 * 色は線を含めて 3:1 以上（docs/design-system.md「構成図の線」）。
 */
import { BOXED_SURFACE } from "@/components/ds/surface-styles"

const SVG_TEXT = "font-ds text-ds-sm"

// Drawn at its own size so the text stays readable (14px) and the lines 1px;
// on a narrow screen the box scrolls sideways, like a table.
const WIDTH = 1000
const HEIGHT = 480

const DESC_ID = "arch-diagram-desc"

type BoxName =
    | "利用者"
    | "Cloudflare Workers"
    | "メール送信"
    | "Workers Builds"
    | "Turso"
    | "Slack"
    | "GitHub リポジトリ"

interface Flow {
    from: BoxName
    to: BoxName
    label: string
    /** SVG path. */
    d: string
    /** Position of the label. */
    labelAt: { x: number; y: number }
    /** Request flows are dashed accent lines, deploy flows solid fg-muted lines. */
    kind: "request" | "deploy"
}

const FLOWS: Flow[] = [
    {
        from: "利用者",
        to: "Cloudflare Workers",
        label: "HTTPS",
        d: "M 190 130 C 270 130, 280 110, 350 110",
        labelAt: { x: 225, y: 105 },
        kind: "request",
    },
    {
        from: "Cloudflare Workers",
        to: "Turso",
        label: "保存・参照",
        d: "M 600 100 L 720 100",
        labelAt: { x: 630, y: 90 },
        kind: "request",
    },
    {
        from: "Cloudflare Workers",
        to: "Slack",
        label: "問い合わせの通知",
        d: "M 600 135 C 660 135, 660 230, 720 230",
        labelAt: { x: 724, y: 190 },
        kind: "request",
    },
    {
        from: "Cloudflare Workers",
        to: "メール送信",
        label: "問い合わせの通知",
        d: "M 390 150 L 390 190",
        labelAt: { x: 400, y: 175 },
        kind: "request",
    },
    {
        from: "GitHub リポジトリ",
        to: "Workers Builds",
        label: "main へのマージ",
        d: "M 190 380 L 350 380",
        labelAt: { x: 215, y: 372 },
        kind: "deploy",
    },
    {
        from: "Workers Builds",
        to: "Cloudflare Workers",
        label: "デプロイ",
        d: "M 570 350 L 570 150",
        labelAt: { x: 500, y: 300 },
        kind: "deploy",
    },
]

/** One sentence per box for the description, in the order they are drawn. */
const BOX_NOTES: [BoxName, string][] = [
    ["利用者", "ブラウザでサイトを開く人"],
    ["Cloudflare Workers", "Next.js 16（App Router）と React 19 を OpenNext で載せた、サイト本体"],
    ["メール送信", "send_email のバインディング。問い合わせをメールで知らせる"],
    ["Workers Builds", "main へのマージでビルドとデプロイをする"],
    ["Turso", "libSQL のデータベース。問い合わせの保存と、ブログ記事の転送先に使う"],
    ["Slack", "Webhook で問い合わせを知らせる"],
    ["GitHub リポジトリ", "ソースコード。main ブランチ"],
]

const DESCRIPTION = [
    "このサイトの構成図。箱は次の 7 つ。",
    ...BOX_NOTES.map(([name, note]) => `${name}：${note}。`),
    "流れは次の 6 本。",
    ...FLOWS.map(({ from, to, label }) => `${from} → ${to}（${label}）。`),
].join("")

export function ArchDiagram() {
    return (
        <div className={`overflow-x-auto ${BOXED_SURFACE}`}>
            <svg
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                width={WIDTH}
                height={HEIGHT}
                className="block max-w-none"
                role="img"
                aria-label="このサイト（onc-limb.com）の構成図"
                aria-describedby={DESC_ID}
            >
                <desc id={DESC_ID}>{DESCRIPTION}</desc>
                <defs>
                    <marker
                        id="arr"
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto"
                    >
                        <path d="M0,0 L10,5 L0,10 z" className="fill-ds-accent" />
                    </marker>
                </defs>

                <ClusterRect x={20} y={20} w={180} h={280} label="利用者" />
                <Box x={30} y={100} w={160} h={60} label="利用者" sub="ブラウザ" />

                <ClusterRect x={330} y={20} w={290} h={440} label="Cloudflare" />
                <Box
                    x={350}
                    y={70}
                    w={250}
                    h={80}
                    label="Cloudflare Workers"
                    sub="OpenNext · Next.js 16 (App Router)"
                    sub2="React 19"
                    accent
                />
                <Box x={350} y={190} w={180} h={60} label="メール送信" sub="send_email" />
                <Box x={350} y={350} w={250} h={60} label="Workers Builds" sub="ビルドとデプロイ" />

                <ClusterRect x={700} y={20} w={280} h={280} label="外部のサービス" />
                <Box x={720} y={70} w={240} h={60} label="Turso" sub="libSQL · drizzle" />
                <Box x={720} y={200} w={240} h={60} label="Slack" sub="Webhook" />

                <ClusterRect x={20} y={330} w={180} h={130} label="GitHub" />
                <Box x={30} y={350} w={160} h={60} label="GitHub リポジトリ" sub="main ブランチ" />

                {FLOWS.map(({ from, to, d, kind }) => (
                    <path
                        key={`${from}-${to}`}
                        d={d}
                        className={kind === "request" ? "stroke-ds-accent" : "stroke-ds-fg-muted"}
                        strokeWidth={1}
                        fill="none"
                        markerEnd="url(#arr)"
                        strokeDasharray={kind === "request" ? "5 5" : undefined}
                    />
                ))}
                {FLOWS.map(({ from, to, label, labelAt }) => (
                    <ArrowLabel key={`${from}-${to}`} x={labelAt.x} y={labelAt.y}>
                        {label}
                    </ArrowLabel>
                ))}
            </svg>

            <div className="mt-ds-3 flex flex-wrap gap-ds-3 font-ds text-ds-sm text-ds-fg-muted">
                <Legend swatch="border-ds-accent">サイト本体の箱</Legend>
                <Legend swatch="border-ds-fg-muted">そのほかの箱</Legend>
                <Legend line="border-t border-dashed border-ds-accent">サイトからの要求の流れ（破線）</Legend>
                <Legend line="border-t border-ds-fg-muted">デプロイの流れ（実線）</Legend>
            </div>
        </div>
    )
}

function ClusterRect({
    x,
    y,
    w,
    h,
    label,
}: {
    x: number
    y: number
    w: number
    h: number
    label: string
}) {
    return (
        <>
            <rect
                x={x}
                y={y}
                width={w}
                height={h}
                fill="none"
                className="stroke-ds-fg-muted"
                strokeWidth={1}
                strokeDasharray="4 3"
            />
            <text
                x={x + 20}
                y={y + 22}
                className={`${SVG_TEXT} fill-ds-fg-muted`}
            >
                {label}
            </text>
        </>
    )
}

function Box({
    x,
    y,
    w,
    h,
    label,
    sub,
    sub2,
    accent = false,
}: {
    x: number
    y: number
    w: number
    h: number
    label: BoxName
    sub?: string
    sub2?: string
    accent?: boolean
}) {
    return (
        <>
            <rect
                x={x}
                y={y}
                width={w}
                height={h}
                className={`fill-ds-bg ${accent ? "stroke-ds-accent" : "stroke-ds-fg-muted"}`}
                strokeWidth={1}
            />
            <text
                x={x + w / 2}
                y={y + (sub ? (sub2 ? 28 : 25) : h / 2 + 5)}
                textAnchor="middle"
                className={`${SVG_TEXT} font-bold fill-ds-fg`}
            >
                {label}
            </text>
            {sub && (
                <text
                    x={x + w / 2}
                    y={y + 45}
                    textAnchor="middle"
                    className={`${SVG_TEXT} fill-ds-fg-muted`}
                >
                    {sub}
                </text>
            )}
            {sub2 && (
                <text
                    x={x + w / 2}
                    y={y + 63}
                    textAnchor="middle"
                    className={`${SVG_TEXT} fill-ds-fg-muted`}
                >
                    {sub2}
                </text>
            )}
        </>
    )
}

function ArrowLabel({
    x,
    y,
    children,
}: {
    x: number
    y: number
    children: React.ReactNode
}) {
    return (
        <text
            x={x}
            y={y}
            className={`${SVG_TEXT} fill-ds-fg-muted`}
        >
            {children}
        </text>
    )
}

function Legend({
    swatch,
    line,
    children,
}: {
    /** Border color class of a filled sample box. */
    swatch?: string
    /** Border classes of a line sample. */
    line?: string
    children: React.ReactNode
}) {
    return (
        <div className="flex items-center gap-ds-2">
            {swatch ? (
                <span className={`block h-ds-2 w-ds-3 border bg-ds-bg ${swatch}`} />
            ) : (
                <span className={`block h-0 w-ds-3 ${line}`} />
            )}
            {children}
        </div>
    )
}
