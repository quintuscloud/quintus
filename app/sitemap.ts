import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: "https://quintus.cloud", changeFrequency: "weekly", priority: 1 }];
}
