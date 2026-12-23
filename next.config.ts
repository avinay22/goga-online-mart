import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },
  // Old customer pages now live at new addresses.
  async redirects() {
    return [
      { source: "/cart", destination: "/basket", permanent: false },
      { source: "/checkout", destination: "/basket", permanent: false },
      { source: "/categories/:path*", destination: "/browse", permanent: false },
      { source: "/profile", destination: "/account", permanent: false },
      { source: "/shops", destination: "/", permanent: false },
      { source: "/products", destination: "/browse", permanent: false },
      ...["/rewards", "/champions", "/return-bag", "/tiffin"].map((source) => ({
        source,
        destination: "/",
        permanent: false,
      })),
    ];
  },
};

export default nextConfig;
