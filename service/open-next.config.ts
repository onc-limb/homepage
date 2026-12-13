import { defineCloudflareConfig } from "@opennextjs/cloudflare/config"
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache"

// Prerendered pages and OG images are served from Workers static assets (read-only; the site has no ISR).
// The cache is copied into the assets by `opennextjs-cloudflare populateCache local` (wrangler.jsonc build.command).
export default defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache })
