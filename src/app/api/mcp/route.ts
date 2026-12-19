import { isLocalOrigin } from "@/lib/http/origin";
import { handleRpc, type RpcRequest } from "@/lib/mcp/server";

/**
 * MCP endpoint (Streamable HTTP transport, JSON responses, no sessions).
 *   claude mcp add --transport http riui http://localhost:3210/api/mcp
 * Local tool: requests from a browser page on another origin are refused
 * (DNS-rebinding protection, as the MCP spec asks).
 */

export async function POST(req: Request) {
  if (!isLocalOrigin(req)) return Response.json({ error: "Origin not allowed" }, { status: 403 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as RpcRequest[];
  const replies = (await Promise.all(messages.map((m) => handleRpc(m)))).filter((r) => r !== null);
  // Only notifications or responses: accepted, nothing to say.
  if (!replies.length) return new Response(null, { status: 202 });
  return Response.json(batch ? replies : replies[0]);
}

/** No server-initiated stream: this server only answers requests. */
export async function GET() {
  return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
}

export async function DELETE() {
  return new Response("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
}
