import { getPublishedArticleBySlug } from "@/lib/articles"

/**
 * 旧ブログの URL。独自のブログは Zenn へ移ったので、公開済みで canonicalUrl のある
 * 記事だけを canonicalUrl へ恒久リダイレクトし、それ以外は 404 を返す。
 */
function hasCanonicalUrl(canonicalUrl: string | null): canonicalUrl is string {
    if (canonicalUrl === null) return false
    // Only an absolute http(s) URL can be redirected to; anything else (a path, a bare host) would throw.
    return URL.canParse(canonicalUrl) && /^https?:$/.test(new URL(canonicalUrl).protocol)
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    const article = await getPublishedArticleBySlug(slug)

    if (!article || !hasCanonicalUrl(article.canonicalUrl)) {
        return new Response(null, { status: 404 })
    }

    return Response.redirect(article.canonicalUrl, 308)
}
