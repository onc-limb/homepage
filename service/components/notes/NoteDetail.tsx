import type { Metadata } from "next"
import type { ReactNode } from "react"

import { KeyValue, type KeyValueItem } from "@/components/ds/KeyValue"
import { Page } from "@/components/ds/Page"
import { DETAIL_STACK } from "@/components/ds/page-styles"
import { PagerDoors } from "@/components/ds/PagerDoors"
import { Prose } from "@/components/ds/Prose"
import { TextLink } from "@/components/ds/TextLink"
import { JsonLd } from "@/components/seo"
import type { FloorGroup } from "@/lib/building/floors"
import type { Note } from "@/lib/notes"
import { bookReadDate, noteDate, noteHref, noteMetaDescription, noteTopics, noteVirtualPath } from "@/lib/notes-meta"
import { breadcrumbJsonLd, createPageMetadata } from "@/lib/seo"

type NoteDetailProps = {
    group: FloorGroup
    note: Note
    prev?: Note
    next?: Note
    peek: ReactNode
}

/**
 * The detail page of a note or a book already resolved by the route (which owns
 * the 404): the frontmatter as a KeyValue, the whole md body and the doors to
 * the neighbours.
 */
export function NoteDetail({ group, note, prev, next, peek }: NoteDetailProps) {
    return (
        <main className="flex-1">
            <JsonLd
                data={breadcrumbJsonLd([
                    { name: "Home", path: "/" },
                    { name: group.name, path: group.url },
                    { name: note.title, path: noteHref(note) },
                ])}
            />
            <Page title={note.title} command={`cat ${noteVirtualPath(note)}`} peek={peek}>
                <div className={DETAIL_STACK}>
                    <div className="max-w-ds-measure">
                        <KeyValue items={keyValueItems(note)} />
                    </div>
                    <Prose markdown={note.body} />
                    <PagerDoors
                        prev={prev && pagerTarget(prev)}
                        next={next && pagerTarget(next)}
                        category={group.name}
                        listHref={group.url}
                    />
                </div>
            </Page>
        </main>
    )
}

/** Metadata of the detail page of a resolved note or book. */
export function noteDetailMetadata(note: Note): Metadata {
    return createPageMetadata({
        title: note.title,
        description: noteMetaDescription(note),
        path: noteHref(note),
    })
}

function pagerTarget(note: Note) {
    return { title: note.title, href: noteHref(note) }
}

// Only an absolute http(s) URL is linked: TextLink alone would also take `//host` or a path of this site.
function isWebUrl(url: string): boolean {
    return /^https?:\/\//i.test(url) && URL.canParse(url)
}

// Rows without a value are left out (the author is required but may be empty).
function keyValueItems(note: Note): KeyValueItem[] {
    const bookItems =
        note.kind === "book"
            ? [
                  { key: "著者", value: note.author },
                  { key: "ISBN", value: note.isbn },
                  {
                      key: "公式サイト",
                      value: note.officialUrl && isWebUrl(note.officialUrl) && (
                          <TextLink href={note.officialUrl}>公式サイトを開く</TextLink>
                      ),
                  },
                  { key: "読んだ日", value: bookReadDate(note) },
              ]
            : []
    return [
        ...bookItems,
        { key: "更新日", value: noteDate(note) },
        { key: "トピック", value: noteTopics(note) },
    ].filter((item) => item.value)
}
