// Admin actions (seed, reset, analyse) need ADMIN_KEY when it is set.
// Open /dashboard?key=YOUR_KEY and the dashboard sends it in a header.
export function isAdmin(req: Request): boolean {
  const key = process.env.ADMIN_KEY;
  if (!key) return true;
  return req.headers.get("x-admin-key") === key;
}

export const forbidden = () => Response.json({ error: "Admin key required" }, { status: 401 });
