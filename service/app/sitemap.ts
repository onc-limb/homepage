import { MetadataRoute } from "next"
import { getEntries } from "@/lib/building/entries"
import { FLOORS, findGroup, visibleGroups } from "@/lib/building/floors"
import { getBookNotes, getThoughtNotes } from "@/lib/notes"
import { noteHref } from "@/lib/notes-meta"
import { getProjects, listProjects, projectHref } from "@/lib/portfolio"
import { getSkills } from "@/lib/skills"
import { hasSkillDetail, skillHref } from "@/lib/skills-meta"

function latestDate(values: string[]): Date | undefined {
    const timestamps = values.map(Date.parse).filter(Number.isFinite)
    if (timestamps.length === 0) return undefined
    return new Date(Math.max(...timestamps))
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://onc-limb.com").replace(/\/$/, "")
    const projects = getProjects()
    const portfolioLastModified = latestDate(projects.map((project) => project.updatedAt))

    // 紙があるときだけ出す分類の一覧ページ
    const entries = await getEntries()
    const optionalListPages: MetadataRoute.Sitemap = FLOORS.flatMap((floor) => visibleGroups(floor, entries))
        .filter((group) => group.hiddenWhenEmpty)
        .map((group) => {
            const dates = entries.filter((entry) => entry.group === group.slug).flatMap((entry) => entry.date ?? [])
            const lastModified = latestDate(dates)
            return {
                url: `${baseUrl}${group.url}`,
                ...(lastModified ? { lastModified } : {}),
                changeFrequency: "monthly" as const,
                priority: 0.9,
            }
        })

    // 静的ページ
    const staticPages: MetadataRoute.Sitemap = [
        {
            url: baseUrl,
            changeFrequency: "weekly",
            priority: 1.0,
        },
        ...FLOORS.map((floor) => ({
            url: `${baseUrl}${floor.url}`,
            changeFrequency: "monthly" as const,
            priority: 0.8,
        })),
        {
            url: `${baseUrl}${findGroup("profile").url}`,
            changeFrequency: "monthly",
            priority: 0.9,
        },
        {
            url: `${baseUrl}${findGroup("histories").url}`,
            changeFrequency: "monthly",
            priority: 0.9,
        },
        {
            url: `${baseUrl}${findGroup("skills").url}`,
            changeFrequency: "monthly",
            priority: 0.9,
        },
        {
            url: `${baseUrl}${findGroup("studies").url}`,
            changeFrequency: "monthly",
            priority: 0.9,
        },
        {
            url: `${baseUrl}${findGroup("portfolios").url}`,
            ...(portfolioLastModified ? { lastModified: portfolioLastModified } : {}),
            changeFrequency: "monthly",
            priority: 0.9,
        },
        ...optionalListPages,
        {
            url: `${baseUrl}${findGroup("contact").url}`,
            changeFrequency: "yearly",
            priority: 0.9,
        },
    ]

    // ポートフォリオ詳細ページ
    const portfolioPages: MetadataRoute.Sitemap = listProjects(projects).map((project) => ({
        url: `${baseUrl}${projectHref(project)}`,
        lastModified: new Date(project.updatedAt),
        changeFrequency: "monthly" as const,
        priority: 0.8,
    }))

    // ノートと本の詳細ページ
    const notePages: MetadataRoute.Sitemap = [...getThoughtNotes(), ...getBookNotes()].map((note) => ({
        url: `${baseUrl}${noteHref(note)}`,
        lastModified: new Date(note.updatedAt),
        changeFrequency: "monthly" as const,
        priority: 0.8,
    }))

    // スキル詳細ページ
    const skillPages: MetadataRoute.Sitemap = getSkills().filter(hasSkillDetail).map((skill) => ({
        url: `${baseUrl}${skillHref(skill)}`,
        changeFrequency: "monthly" as const,
        priority: 0.8,
    }))

    return [...staticPages, ...portfolioPages, ...notePages, ...skillPages]
}
