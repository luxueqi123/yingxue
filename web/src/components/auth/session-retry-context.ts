import { createContext } from "react";

// Optional routes stay visible on session failure. Let them retry the existing
// hydrator without starting a second, independent sign-in flow.
export const SessionRetryContext = createContext<(() => void) | null>(null);
