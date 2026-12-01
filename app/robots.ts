import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/aiweconnect-social-v2.jpg", "/icon.png", "/logomax.png"],
      disallow: [
        "/api/",
        "/auth/",
        "/login",
        "/register",
        "/agent",
        "/agent/",
        "/bpo",
        "/bpo/",
        "/bop",
        "/bop/",
        "/controler",
        "/controler/",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
