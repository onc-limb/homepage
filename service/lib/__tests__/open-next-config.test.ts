import fs from "node:fs"
import path from "node:path"
import { describe, it, expect } from "vitest"

const SERVICE = path.resolve(__dirname, "../..")
const read = (file: string) => fs.readFileSync(path.join(SERVICE, file), "utf-8")

// Prerendered pages and OG images must be served from the build on Workers.
// With the default (dummy) incremental cache the Worker runs the OG image route per request,
// cannot read the font file, and answers 500.
describe("serving the prerendered output on Workers", () => {
    it("uses the static assets incremental cache", () => {
        const config = read("open-next.config.ts")
        expect(config).toMatch(/overrides\/incremental-cache\/static-assets-incremental-cache/)
        expect(config).toMatch(/incrementalCache:\s*staticAssetsIncrementalCache/)
    })

    it("copies the cache into the assets in the build command", () => {
        const command = /"command":\s*"([^"]+)"/.exec(read("wrangler.jsonc"))?.[1] ?? ""
        expect(command).toMatch(/^opennextjs-cloudflare build && opennextjs-cloudflare populateCache local$/)
    })
})
