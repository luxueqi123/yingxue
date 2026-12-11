export function isGuestWorkspacePath(pathname: string) {
    return (
        ["/", "/home", "/create", "/pricing", "/toolbox", "/workbench", "/video-templates", "/ai-video-templates", "/mcp", "/referral", "/blog", "/help", "/about", "/changelog"].includes(pathname) ||
        /^\/(?:blog|video-templates|ai-video-templates)\/[a-z0-9-]+\/?$/.test(pathname)
    );
}
