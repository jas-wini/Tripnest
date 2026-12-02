import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Bundle the Admin SDK's CommonJS-to-ESM dependency chain for Vercel Functions.
  transpilePackages: ["firebase-admin", "jwks-rsa", "jose"],
};

export default nextConfig;
