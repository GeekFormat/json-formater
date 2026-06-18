const path = require('path')

const nextConfig = {
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  trailingSlash: true,
  skipTrailingSlashRedirect: true,
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
      }
    }

    config.resolve.alias = {
      ...config.resolve.alias,
      '@': path.join(__dirname, 'src'),
    }

    return config
  },
}

module.exports = nextConfig
