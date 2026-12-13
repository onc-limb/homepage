import matter from "gray-matter"
import type { z } from "zod"
import {
    bookFrontmatterSchema,
    thoughtFrontmatterSchema,
    type BookFrontmatter,
    type ThoughtFrontmatter,
} from "./validations/notes"

export type ThoughtNote = ThoughtFrontmatter & {
    /** md の本文（frontmatter を除いたもの）。部分的に解析せず、そのまま返す */
    body: string
}
export type BookNote = BookFrontmatter & {
    /** md の本文（frontmatter を除いたもの）。部分的に解析せず、そのまま返す */
    body: string
}
export type Note = ThoughtNote | BookNote

export interface NoteSource {
    key: string // require.context のキー（./thoughts/<file>.md か ./books/<file>.md）
    raw: string
}

// docs/notes 配下のすべての .md を読み込む（置き場はキーの最初の階層で決まる）
// @ts-expect-error require.context is webpack specific
const requireContext = require.context("../docs/notes", true, /\.md$/)
const noteSources: NoteSource[] = requireContext.keys().map((key: string) => {
    const mdModule = requireContext(key)
    // raw-loader はデフォルトエクスポートとして文字列を返す
    return { key, raw: typeof mdModule === "string" ? mdModule : mdModule.default || mdModule }
})

/** md が thoughts/・books/ 直下にないとき */
export class NoteLocationError extends Error {
    readonly file: string
    constructor(file: string) {
        super(`${file}: a note md must be placed as ./thoughts/<file>.md or ./books/<file>.md`)
        this.name = "NoteLocationError"
        this.file = file
    }
}

/** frontmatter がスキーマに合わないとき。cause に ZodError を持つ */
export class NoteFrontmatterError extends Error {
    readonly file: string
    constructor(file: string, cause: z.ZodError) {
        super(`${file}: invalid frontmatter: ${cause.issues.map(describeIssue).join("; ")}`, { cause })
        this.name = "NoteFrontmatterError"
        this.file = file
    }
}

function describeIssue(issue: z.ZodError["issues"][number]): string {
    const where = issue.code === "unrecognized_keys"
        ? issue.keys.map((key) => [...issue.path, key].join(".")).join(", ")
        : issue.path.join(".")
    return `${where || "(root)"} ${issue.message}`
}

/** frontmatter の YAML が読めないとき */
export class NoteYamlError extends Error {
    readonly file: string
    constructor(file: string, cause: unknown) {
        super(`${file}: cannot read the frontmatter YAML: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
        this.name = "NoteYamlError"
        this.file = file
    }
}

/** id がファイル名（.md を除く）と違うとき。URL は id で決まるので、写した雛形の id の直し忘れで 2 本が同じ URL になるのを防ぐ */
export class NoteIdError extends Error {
    readonly file: string
    constructor(file: string, id: string, expected: string) {
        super(`${file}: id "${id}" must match the file name "${expected}"`)
        this.name = "NoteIdError"
        this.file = file
    }
}

const FOLDER_PATTERN = /^\.\/(thoughts|books)\/([^/]+)\.md$/

/** 1 つの md を検証して型付きの値にする。置き場が使うスキーマを決めるので、kind と置き場の食い違いは kind の失敗になる */
export function parseNoteSource({ key, raw }: NoteSource): Note {
    const match = FOLDER_PATTERN.exec(key)
    if (!match) throw new NoteLocationError(key)
    const [, folder, fileName] = match
    let file: matter.GrayMatterFile<string>
    try {
        file = matter(raw)
    } catch (error) {
        throw new NoteYamlError(key, error)
    }
    const { data, content } = file
    const parsed = folder === "thoughts" ? thoughtFrontmatterSchema.safeParse(data) : bookFrontmatterSchema.safeParse(data)
    if (!parsed.success) throw new NoteFrontmatterError(key, parsed.error)
    if (parsed.data.id !== fileName) throw new NoteIdError(key, parsed.data.id, fileName)
    return { ...parsed.data, body: content }
}

// updatedAt の新しい順。同じ時刻なら id の昇順、それも同じなら kind の昇順
function compareNotes(a: { note: Note; time: number }, b: { note: Note; time: number }): number {
    return b.time - a.time || a.note.id.localeCompare(b.note.id) || a.note.kind.localeCompare(b.note.kind)
}

/** すべての md を検証し（publish: false も）、publish: true のものだけを決まった順で返す */
export function parseNoteSources(sources: NoteSource[]): Note[] {
    // webpack が同じファイルを複数回渡すことがあるので、キーで重複を除く
    const unique = [...new Map(sources.map((source) => [source.key, source])).values()]
    return unique
        .map(parseNoteSource)
        .filter((note) => note.publish)
        .map((note) => ({ note, time: Date.parse(note.updatedAt) }))
        .sort(compareNotes)
        .map(({ note }) => note)
}

export function isThoughtNote(note: Note): note is ThoughtNote {
    return note.kind === "thought"
}

export function isBookNote(note: Note): note is BookNote {
    return note.kind === "book"
}

export function getNotes(): Note[] {
    return parseNoteSources(noteSources)
}

export function getThoughtNotes(): ThoughtNote[] {
    return getNotes().filter(isThoughtNote)
}

export function getBookNotes(): BookNote[] {
    return getNotes().filter(isBookNote)
}
