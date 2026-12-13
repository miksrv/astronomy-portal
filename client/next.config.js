const { i18n } = require('./next-i18next.config.js')
const { version } = require('./package.json')

// Sent with every page and asset. No full CSP yet (inline Metrika/GTM snippets and JSON-LD
// would need nonces): only framing is restricted. Yandex Metrika's click map shows the site
// in a frame on its own domains, so those stay allowed.
const securityHeaders = [
    {
        key: 'Content-Security-Policy',
        value: "frame-ancestors 'self' https://metrika.yandex.ru https://metrika.yandex.by https://metrika.yandex.com https://metrika.yandex.com.tr https://webvisor.com https://*.webvisor.com"
    },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }
]

/** @type {import('next').NextConfig} */
const nextConfig = {
    compiler: {
        removeConsole: process.env.NODE_ENV === 'production'
    },
    // Inlined as a plain string at build time: importing package.json from a component
    // would ship the whole file (every dependency and script) in the client chunks
    env: {
        NEXT_PUBLIC_APP_VERSION: version
    },
    // The public sitemap URL is "/sitemap" (see public/robots.txt), served by the
    // pages/api/sitemap.ts route handler. It can't live at pages/sitemap.tsx as a normal
    // page: Next.js reserves any route resolving to "/sitemap" as an App Router metadata
    // route and rejects `getServerSideProps` there, even under the Pages Router.
    async headers() {
        return [{ source: '/:path*', headers: securityHeaders }]
    },
    async rewrites() {
        return [
            {
                source: '/sitemap',
                destination: '/api/sitemap'
            }
        ]
    },
    i18n,
    images: {
        remotePatterns: [
            {
                hostname: 'api.astro.miksoft.pro',
                port: '',
                protocol: 'https'
            },
            {
                hostname: 'astro.miksoft.pro',
                port: '',
                protocol: 'https'
            },
            {
                hostname: 'miksoft.pro',
                port: '',
                protocol: 'https'
            },
            // DSS2 cut-outs of the sky for objects without a photo of our own (utils/skySurvey.ts)
            {
                hostname: 'skyview.gsfc.nasa.gov',
                pathname: '/current/cgi/runquery.pl',
                port: '',
                protocol: 'https'
            },
            // Local backend (composer serve) - dev-only, kept out of production builds.
            ...(process.env.NODE_ENV !== 'production'
                ? [
                      {
                          hostname: 'localhost',
                          port: '8080',
                          protocol: 'http'
                      }
                  ]
                : [])
        ],
        // unoptimized - When true, the source image will be served as-is instead of changing quality,
        // size, or format. Defaults to false.
        unoptimized: false,
        // Source filenames are content-stable (timestamp+hash, e.g. "1724643303_651fa9ed48a44cf1cd38_preview.jpg")
        // and never get overwritten in place - a new upload always gets a new filename. So the resulting
        // /_next/image URL for a given photo+size never changes either, and it's safe to cache it far longer
        // than the Next.js default of 4h (14400s). This reduces how often crawlers (e.g. Yandex) and CDNs
        // re-fetch the same optimized image.
        //
        // Not a year, though: when sharp fails for any reason (it cannot be loaded, it times out)
        // Next silently serves the ORIGINAL file and caches that for this same TTL, retrying only
        // after it expires. From August to November 2026 a stale sharp copy nested under
        // node_modules/next on the VPS shadowed the real one and failed to load, so every image
        // was a multi-megabyte pass-through, cached for a year (found and fixed in 4.15.1; the
        // deploy now syncs the server bundle with --delete and checks sharp the way Next resolves
        // it). 30 days keeps crawler re-fetches rare and lets a bad entry heal; nginx keeps its own
        // copy for 7 days on top (config/nginx.conf).
        minimumCacheTTL: 2592000 // 30 days
    },
    experimental: {
        // sharp's time limit per image. The default 7 s assumes spare cores: on the 1-CPU VPS a
        // crawler fetching a dozen sizes of multi-megapixel astrophotos at once queues them behind
        // each other, and a trip of the limit means an unoptimized original cached for a month
        // (see minimumCacheTTL above). The pipeline itself takes ~0.2-0.4 s per image there.
        imgOptTimeoutInSeconds: 30
    },
    output: 'standalone',
    poweredByHeader: false,
    reactStrictMode: true,
    // d3/celestial.min.js are plain <Script src="/scripts/..."> tags loaded in pages/_app.tsx -
    // static public assets, never bundled by webpack/Turbopack, so they don't belong here.
    // Only actual npm packages that ship untranspiled ESM need to be listed.
    transpilePackages: ['echarts-for-react', 'echarts']
}

module.exports = nextConfig
