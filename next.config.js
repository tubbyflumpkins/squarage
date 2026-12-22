// Product photos from admin (NEXT_PUBLIC_CATALOG_SOURCE=admin): its own origin serves them for
// now, and ADMIN_PHOTO_ORIGIN names a separate photo host when there is one. Nothing is added
// when neither is set, so the Shopify-only config is unchanged. A malformed value never breaks
// a Shopify-mode build: it is skipped with a warning. In admin mode it stops the build, naming
// the variable, because admin's photos could not be shown.
function adminPhotoPatterns() {
  const adminMode = process.env.NEXT_PUBLIC_CATALOG_SOURCE === 'admin'
  return ['ADMIN_STORE_URL', 'ADMIN_PHOTO_ORIGIN'].flatMap((name) => {
    const value = process.env[name]
    if (!value) return []
    let url
    try {
      url = new URL(value)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('not http(s)')
    } catch {
      const message = `next.config.js: ${name} is not a valid http(s) origin`
      if (adminMode) throw new Error(message)
      console.warn(`${message}; ignored (catalog source is shopify)`)
      return []
    }
    return [{
      protocol: url.protocol.replace(':', ''),
      hostname: url.hostname,
      ...(url.port ? { port: url.port } : {}),
    }]
  })
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config) => {
    config.experiments = { ...config.experiments, asyncWebAssembly: true };
    config.module.rules.push({ test: /\.wasm$/, type: 'webassembly/async' });
    return config;
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cdn.shopify.com',
      },
      ...adminPhotoPatterns(),
    ],
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
  },
  compress: true,
  poweredByHeader: false,
  reactStrictMode: true,
  compiler: {
    // Keep console.error so server-side failures (SMTP, Meta CAPI) stay
    // visible in Vercel logs; strip the rest in production.
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error'] } : false,
  },
  // Admin mode only (with the switch unset there is no `rewrites` key at all, and a policy file is served
  // as it lies in public/). A policy asked for by its own address is answered with admin mode's wording
  // (app/api/policy/[file]/route.ts): `beforeFiles` is checked before the files of public/.
  ...(process.env.NEXT_PUBLIC_CATALOG_SOURCE === 'admin'
    ? { rewrites: async () => ({ beforeFiles: [{ source: '/policies/:file', destination: '/api/policy/:file' }] }) }
    : {}),
  headers: async () => {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin',
          },
        ],
      },
      // Admin mode only, and only where the card fields are: `payment` for the site and Stripe's frames.
      // With the switch unset the header is exactly what it was. (The site sends no CSP.)
      ...(process.env.NEXT_PUBLIC_CATALOG_SOURCE === 'admin'
        ? [...['/checkout/:path*', '/pay/:token'].map((source) => ({
            source,
            headers: [{
              key: 'Permissions-Policy',
              value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://js.stripe.com" "https://*.js.stripe.com" "https://hooks.stripe.com")',
            }],
          })),
          // Admin mode only: the checkout, an order, a custom link and an office order's payment link (a token in the address, or a
          // payment form). Their pages ask for the same in <meta> tags, but Next streams those after
          // </head>; the response header is there before any byte of the page. `origin`, never
          // `same-origin`: the next page of this site must not receive a token address. A later rule
          // wins over the `/:path*` one for the same key. `/custom/:token` and not `/custom/:path*`,
          // which would also match the plain /custom page (in the sitemap, to be indexed).
          ...['/checkout/:path*', '/order/:path*', '/custom/:token', '/pay/:token'].map((source) => ({
            source,
            headers: [
              { key: 'Referrer-Policy', value: 'origin' },
              { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
            ],
          }))]
        : []),
      {
        source: '/fonts/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/images/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ]
  },
}

module.exports = nextConfig