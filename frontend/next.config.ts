import type { NextConfig } from "next";

// "browser" runs everything in the visitor's browser and is used on the public site.
// "local" talks to the Python engine on this computer.
const hosted = process.env.VERCEL || process.env.NETLIFY;
const engine =
  process.env.NEXT_PUBLIC_ENGINE || (hosted && !process.env.NEXT_PUBLIC_API_URL ? "browser" : "local");

const config: NextConfig = {
  env: { NEXT_PUBLIC_ENGINE: engine },
  turbopack: { root: import.meta.dirname },
};

export default config;
