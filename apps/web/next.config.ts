import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  transpilePackages: ["@ophth-workbench/shared", "@ophth-workbench/ui"],
};

export default nextConfig;
