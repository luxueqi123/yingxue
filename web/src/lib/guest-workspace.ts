export function isGuestWorkspacePath(pathname: string) {
    return ["/", "/home", "/create", "/pricing", "/toolbox", "/video-templates", "/mcp"].includes(pathname);
}
