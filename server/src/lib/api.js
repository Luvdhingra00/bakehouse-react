import { ZodError } from "zod";
import { getSession } from "./auth.js";
import { connectDB } from "./db.js";

// Handlers return ok()/fail() objects; wrap() sends them.
export const ok = (data, status = 200) => ({ status, body: data });
export const fail = (message, status = 400, extra = {}) => ({ status, body: { error: message, ...extra } });

// role: undefined = public, "user" = any logged-in user, "admin" = admin only
// fn(req, session) -> ok()/fail()
export function wrap(fn, { role } = {}) {
  return async (req, res) => {
    const send = (r) => res.status(r.status).json(r.body);
    try {
      let session = null;
      if (role) {
        session = await getSession(req);
        if (!session) return send(fail("Please log in to continue", 401));
        if (role === "admin" && session.role !== "admin") return send(fail("Forbidden", 403));
      }
      await connectDB();
      const r = await fn(req, session, res);
      if (r) send(r);
    } catch (err) {
      if (err instanceof ZodError) {
        return send(
          fail(err.issues[0]?.message || "Invalid input", 400, {
            issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
          })
        );
      }
      if (err?.code === 11000) return send(fail("A record with that value already exists", 409));
      if (err?.name === "CastError") return send(fail("Invalid id", 400));
      console.error(err);
      send(fail("Something went wrong on the server", 500));
    }
  };
}
