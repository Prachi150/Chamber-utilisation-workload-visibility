import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A static site: the dashboard runs entirely in the browser (it calls IOsense directly),
  // so `next build` writes plain files to out/ that any web server can host – including one
  // inside LG's network. `npm run start` serves them on port 8424 (scripts/serve-static.mjs).
  output: "export",
};

export default nextConfig;
