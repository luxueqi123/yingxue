export function isGuestWorkspacePath(pathname: string) {
    return ["/", "/home", "/create", "/pricing", "/toolbox", "/video-templates", "/mcp", "/blog", "/help", "/about"].includes(pathname) || /^\/blog\/[a-z0-9-]+\/?$/.test(pathname);
}
