// GET /api/health: is the app up? No database call, so it can't be used to load the database.
export async function GET() {
  return Response.json({ ok: true, time: new Date().toISOString() });
}
