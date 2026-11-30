import { Router } from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { wrap, ok, fail } from "../lib/api.js";
import { registerSchema, loginSchema } from "../lib/validators.js";
import { signToken, setAuthCookie, clearAuthCookie, getSession } from "../lib/auth.js";
import { connectDB } from "../lib/db.js";

const r = Router();
const pub = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role, phone: u.phone, address: u.address });

r.post("/register", wrap(async (req, _s, res) => {
  const data = registerSchema.parse(req.body || {});
  if (await User.findOne({ email: data.email })) return fail("An account with this email already exists", 409);
  // Role is ALWAYS "customer" here - admins are created with the seed script.
  const user = await User.create({
    name: data.name, email: data.email, phone: data.phone,
    password: await bcrypt.hash(data.password, 12), role: "customer",
  });
  setAuthCookie(res, await signToken({ id: user._id.toString(), role: user.role, name: user.name, email: user.email }));
  return ok({ user: pub(user) }, 201);
}));

r.post("/login", wrap(async (req, _s, res) => {
  const { email, password } = loginSchema.parse(req.body || {});
  const user = await User.findOne({ email }).select("+password");
  // Same message for unknown email and wrong password
  if (!user || !(await bcrypt.compare(password, user.password))) return fail("Invalid email or password", 401);
  setAuthCookie(res, await signToken({ id: user._id.toString(), role: user.role, name: user.name, email: user.email }));
  return ok({ user: pub(user) });
}));

r.post("/logout", (_req, res) => {
  clearAuthCookie(res);
  res.json({ success: true });
});

r.get("/me", wrap(async (req) => {
  const session = await getSession(req);
  if (!session) return ok({ user: null });
  const user = await User.findById(session.id).lean();
  return ok({ user: user ? pub(user) : null });
}));

r.put("/me", wrap(async (req, session) => {
  const body = req.body || {};
  const user = await User.findByIdAndUpdate(
    session.id,
    {
      ...(body.name ? { name: String(body.name).trim().slice(0, 80) } : {}),
      phone: String(body.phone ?? "").slice(0, 20),
      address: String(body.address ?? "").slice(0, 300),
    },
    { new: true }
  ).lean();
  return ok({ user: pub(user) });
}, { role: "user" }));

export default r;
