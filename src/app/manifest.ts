import type { MetadataRoute } from "next";

/**
 * Makes the site installable: "Add to Home Screen" on a phone gives it an
 * icon and opens it without the browser around it. It is still this website —
 * there is no app store build, and nothing works offline.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "IMPACT — Eastwood Montreux",
    short_name: "IMPACT",
    description: "Projects, check-ins and campus sign-out.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#fbfbfd",
    theme_color: "#000077",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
