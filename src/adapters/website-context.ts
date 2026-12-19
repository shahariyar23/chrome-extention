export interface SiteMappingContext {
  hostname: string;
  pathname: string;
}

export function createSiteMappingContext(urlValue: string): SiteMappingContext | null {
  try {
    const url = new URL(urlValue);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.hostname.length === 0 ||
      url.username.length > 0 ||
      url.password.length > 0
    ) {
      return null;
    }
    return {
      hostname: url.hostname.toLowerCase(),
      pathname: normalizePathname(url.pathname),
    };
  } catch {
    return null;
  }
}

function normalizePathname(pathname: string): string {
  const segments = pathname
    .split("/")
    .map((segment) => {
      if (
        /^[0-9a-f]{8}-[0-9a-f-]{27,}$/iu.test(segment) ||
        /^\d{5,}$/u.test(segment) ||
        /^[a-z0-9_-]{24,}$/iu.test(segment)
      ) {
        return ":dynamic";
      }
      return segment.slice(0, 80);
    });
  return segments.join("/").slice(0, 256) || "/";
}
