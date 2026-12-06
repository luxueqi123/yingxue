export function isGuestWorkspacePath(pathname: string) {
    return ["/", "/home", "/create", "/pricing", "/toolbox", "/video-templates", "/mcp", "/blog", "/help", "/about", "/changelog"].includes(pathname) || /^\/(?:blog|video-templates)\/[a-z0-9-]+\/?$/.test(pathname);
}
