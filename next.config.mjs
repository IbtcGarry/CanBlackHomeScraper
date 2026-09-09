import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // A stray lockfile in a parent dir can confuse workspace-root detection.
  turbopack: { root },
  // playwright is used only by the CLI / server-side scrapers — never bundled.
  serverExternalPackages: ["playwright", "playwright-core"],
};

export default nextConfig;
