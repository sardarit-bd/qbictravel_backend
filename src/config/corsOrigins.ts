const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  "http://localhost:3000",
  "http://192.168.0.105:3000",
  "https://phukettours.com",
  "https://www.phukettours.com",
  "http://72.61.112.137",
  "https://72.61.112.137",
  "https://app.whed.sardarit.cloud",
  "https://phuket.sardarit.cloud",
];

/**
 * Returns the centralized list of allowed frontend origins for HTTP CORS,
 * CSRF protection, and Socket.IO handshakes. Never uses wildcard origins
 * because credentials are enabled.
 */
export const getAllowedOrigins = (): string[] => {
  const origins = [...DEFAULT_ALLOWED_ORIGINS];

  if (process.env.FRONTEND_URL) {
    const configuredUrls = process.env.FRONTEND_URL.split(",")
      .map((url) => url.trim())
      .filter(Boolean);

    for (const url of configuredUrls) {
      if (url !== "*" && !origins.includes(url)) {
        origins.push(url);
      }
    }
  }

  return origins;
};
