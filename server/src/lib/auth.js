import { SignJWT, jwtVerify } from "jose";

export const COOKIE_NAME = "bakehouse_token";

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error("JWT_SECRET is not set");
  return new TextEncoder().encode(s);
}

export async function signToken(payload) {
  return new SignJWT(payload).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("7d").sign(secret());
}

export async function verifyToken(token) {
  try {
    const { payload } = await jwtVerify(token, secret());
    return payload;
  } catch {
    return null;
  }
}

const cookieOpts = () => ({
  httpOnly: true,
  sameSite: process.env.NODE_ENV === "production" && process.env.CROSS_SITE === "1" ? "none" : "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
});

export function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, { ...cookieOpts(), maxAge: 1000 * 60 * 60 * 24 * 7 });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOpts());
}

// Returns { id, role, name, email } or null
export async function getSession(req) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return null;
  const p = await verifyToken(token);
  return p ? { id: p.id, role: p.role, name: p.name, email: p.email } : null;
}
