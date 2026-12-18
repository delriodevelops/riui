import "server-only";
import { BadRequest } from "@/lib/store/store";

/**
 * RIUI is a local tool. Requests that change keys or reach the MCP server
 * from a page on another origin are refused (CSRF and DNS rebinding).
 */
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export const isLocalOrigin = (req: Request) => {
  const origin = req.headers.get("origin");
  return !origin || LOCAL.test(origin);
};

export function assertLocal(req: Request) {
  if (!isLocalOrigin(req)) throw new BadRequest("Origen no permitido");
}
