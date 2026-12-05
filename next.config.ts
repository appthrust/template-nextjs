import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Proxy serves site/ directly; include it in every server trace so standalone
  // carries the same tree at process.cwd()/site without copying it into public/.
  outputFileTracingIncludes: { "/*": ["./site/**/*"] },
};

export default nextConfig;
