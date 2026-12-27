import type { NextConfig } from "next";

// The public site has no engine behind it, unless an engine address is set.
const hosted = process.env.VERCEL || process.env.NETLIFY;
const showcase = hosted && !process.env.NEXT_PUBLIC_API_URL ? "1" : "";

const config: NextConfig = {
  env: { NEXT_PUBLIC_SHOWCASE: showcase },
  turbopack: { root: import.meta.dirname },
};

export default config;
