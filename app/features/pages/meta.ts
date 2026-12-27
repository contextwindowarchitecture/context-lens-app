// The share metadata of a static page.

interface ShareMeta {
  title: string;
  description: string;
  /** The page's own absolute address. */
  url: string;
  /** The absolute address of a 1200 by 630 picture. */
  image: string;
}

/** Document title, description, and the Open Graph and Twitter card tags. */
export function shareMeta({ title, description, url, image }: ShareMeta) {
  return [
    { title: `${title} · Context Lens` },
    { name: "description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "Context Lens" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: url },
    { property: "og:image", content: image },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:image", content: image },
  ];
}
