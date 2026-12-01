import type { MetadataRoute } from "next";
import { SITE_URL, SOCIAL_IMAGE_PATH } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: SITE_URL,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
      images: [`${SITE_URL}${SOCIAL_IMAGE_PATH}`],
    },
  ];
}
