/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["adm-zip", "unpdf", "pdfjs-dist", "@prisma/client", "tesseract.js"],
  experimental: {
    // Chunked video uploads are ~4MB; keep headroom above the old 10MB default.
    middlewareClientMaxBodySize: "32mb",
    serverActions: {
      bodySizeLimit: "500mb"
    }
  },
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"]
    };
    return config;
  }
};

export default nextConfig;
