/** Fail closed for legacy web endpoints until the reviewed Fastify integration is ready.
 * Never accept an environment override from a request. Development-only demo behavior is preserved.
 */
export function blockLegacyApi(mode: string | undefined = process.env.NODE_ENV): Response | undefined {
  if (mode === "development") return undefined;
  return Response.json({ error: "Not found" }, {
    status: 404,
    headers: { "Cache-Control": "private, no-store" },
  });
}
