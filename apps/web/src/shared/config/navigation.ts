export interface NavTab {
  href: string;
  label: string;
  icon: "agent" | "projects" | "tasks" | "content" | "settings";
}

export const NAV_TABS: NavTab[] = [
  { href: "/tasks", label: "Задачи", icon: "tasks" },
  { href: "/projects", label: "Проекты", icon: "projects" },
  { href: "/agent", label: "Агент", icon: "agent" },
  { href: "/content", label: "Контент", icon: "content" },
  { href: "/settings", label: "Настройки", icon: "settings" },
];

const ROOT_ROUTES = ["/agent", "/projects", "/tasks", "/content", "/settings"];

export function isRootRoute(pathname: string): boolean {
  return ROOT_ROUTES.includes(pathname);
}

export function isTabActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isFocusedRoute(pathname: string): boolean {
  return (
    pathname.startsWith("/tasks/") ||
    pathname.startsWith("/projects/new") ||
    pathname.startsWith("/content/generate") ||
    /^\/content\/posts\/[^/]+\/versions$/.test(pathname)
  );
}

export function getBackFallback(pathname: string): string {
  if (pathname.startsWith("/agent/")) return "/agent";
  if (pathname.startsWith("/tasks/")) return "/tasks";
  if (pathname.startsWith("/projects/")) return "/projects";
  if (/^\/content\/posts\/[^/]+\/versions$/.test(pathname)) return pathname.replace(/\/versions$/, "");
  if (pathname.startsWith("/content/")) return "/content";
  if (pathname.startsWith("/settings/")) return "/settings";
  return "/agent";
}
