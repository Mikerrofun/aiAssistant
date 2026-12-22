export interface NavTab {
  href: string;
  label: string;
  icon: "home" | "projects" | "summary" | "content" | "settings";
}

export const NAV_TABS: NavTab[] = [
  { href: "/", label: "Главная", icon: "home" },
  { href: "/projects", label: "Проекты", icon: "projects" },
  { href: "/summary", label: "Сводка", icon: "summary" },
  { href: "/content", label: "Контент", icon: "content" },
  { href: "/settings", label: "Настройки", icon: "settings" },
];

const ROOT_ROUTES = ["/", "/projects", "/summary", "/content", "/settings"];

export function isRootRoute(pathname: string): boolean {
  return ROOT_ROUTES.includes(pathname);
}

export function isTabActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isFocusedRoute(pathname: string): boolean {
  return (
    pathname.startsWith("/voice") ||
    pathname.startsWith("/tasks/") ||
    pathname.startsWith("/projects/new") ||
    pathname.startsWith("/content/generate") ||
    /^\/content\/posts\/[^/]+\/versions$/.test(pathname)
  );
}

export function getBackFallback(pathname: string): string {
  if (pathname === "/voice/review") return "/voice";
  if (pathname.startsWith("/voice")) return "/";
  if (pathname.startsWith("/tasks/")) return "/";
  if (pathname.startsWith("/projects/")) return "/projects";
  if (/^\/content\/posts\/[^/]+\/versions$/.test(pathname)) return pathname.replace(/\/versions$/, "");
  if (pathname.startsWith("/content/")) return "/content";
  if (pathname.startsWith("/settings/")) return "/settings";
  return "/";
}
