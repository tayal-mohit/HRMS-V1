import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@hrms/ui", "@hrms/contracts", "@hrms/security"],
  poweredByHeader: false,
};

export default nextConfig;
