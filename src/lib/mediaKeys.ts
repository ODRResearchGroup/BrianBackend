export function mediaKeyFromLink(link: string | null | undefined): string | null {
  if (!link) {
    return null;
  }
  try {
    return new URL(link, "http://localhost").searchParams.get("key");
  } catch {
    return null;
  }
}
