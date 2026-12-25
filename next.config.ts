import type { NextConfig } from "next";
const config: NextConfig = {
  ...(process.env.GYM_DESKTOP_BUILD === "1" ? { output: "standalone" as const } : {}),
  poweredByHeader: false,
  serverExternalPackages: ["whatsapp-web.js", "qrcode", "unzipper", "archiver"],
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }
    ] }];
  }
};
export default config;
