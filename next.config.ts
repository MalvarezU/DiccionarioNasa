import type { NextConfig } from "next";

/** Host público de R2 (dominio custom). r2.dev siempre permitido (bucket test). */
const r2Hostname = (() => {
  try {
    const hostname = new URL(process.env.R2_PUBLIC_BASE_URL ?? "").hostname;
    return hostname || undefined;
  } catch {
    return undefined;
  }
})();

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    remotePatterns: [
      // Bucket de test (r2.dev) y prod (dominio custom vía env)
      { protocol: "https", hostname: "*.r2.dev" },
      ...(r2Hostname ? [{ protocol: "https" as const, hostname: r2Hostname }] : []),
    ],
  },
  /* config options here */
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
  experimental: {
    // Sandbox de build en hosting compartido (Hostinger): limita hilos/
    // procesos que el sandbox no puede crear (os error 11 con 63 workers).
    cpus: 2,
    workerThreads: false,
  },
  allowedDevOrigins: [
    "preview-chat-c0b3a305-afb6-43bb-a109-680dbc0aec86.space-z.ai",
  ],
  async redirects() {
    return [
      { source: "/admin/courses", destination: "/admin/cursos", permanent: false },
      { source: "/admin/courses/:path*", destination: "/admin/cursos/:path*", permanent: false },
      { source: "/admin/illustrations", destination: "/admin/ilustraciones", permanent: false },
      { source: "/admin/illustrations/:path*", destination: "/admin/ilustraciones/:path*", permanent: false },
    ]
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          { key: "X-DNS-Prefetch-Control", value: "on" },
        ],
      },
    ];
  },
};

export default nextConfig;
