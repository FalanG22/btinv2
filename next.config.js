/** @type {import('next').NextConfig} */
const nextConfig = {
  // Permite compilar una versión de producción sin pisar la carpeta del servidor de desarrollo.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'placehold.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'www.indiawarehousing.in',
        port: '',
        pathname: '/**',
      }
    ],
  },
};

module.exports = nextConfig;
