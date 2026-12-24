/**
 * 旧 URL と新しい URL の対応表。
 * next.config.mjs は .mjs なので lib/building/floors.ts (TypeScript) を import できず、
 * 行き先はここに直接書く。FLOORS の値（findGroup("contact").url = /1f/contact、
 * findGroup("profile").url = /1f/profile、findGroup("skills").url = /2f/skills、
 * findGroup("portfolios").url = /3f/portfolios、findGroup("books").url = /3f/books、
 * findFloor("rf").url = /rf、SOCIAL_LINKS の Zenn の url）と同じであることを
 * lib/__tests__/redirects.test.ts で縛る。
 */

/** @type {{ source: string; destination: string; permanent: true }[]} */
export const PERMANENT_REDIRECTS = [
    { source: "/contact", destination: "/1f/contact", permanent: true },
    { source: "/social", destination: "/rf", permanent: true },
    { source: "/profile", destination: "/1f/profile", permanent: true },
    { source: "/skills", destination: "/2f/skills", permanent: true },
    { source: "/portfolio", destination: "/3f/portfolios", permanent: true },
    { source: "/portfolio/:id", destination: "/3f/portfolios/:id", permanent: true },
    { source: "/blog", destination: "https://zenn.dev/onclimb", permanent: true },
    { source: "/books", destination: "/3f/books", permanent: true },
]
