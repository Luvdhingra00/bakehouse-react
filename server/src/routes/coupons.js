import { Router } from "express";
import Coupon from "../models/Coupon.js";
import Product from "../models/Product.js";
import { wrap, ok, fail } from "../lib/api.js";
import { couponSchema } from "../lib/validators.js";
import { evaluateCoupon } from "../lib/coupon.js";

const r = Router();

r.get("/", wrap(async () => ok({ coupons: await Coupon.find().sort({ createdAt: -1 }).lean() }), { role: "admin" }));

r.post("/", wrap(async (req) => {
  const data = couponSchema.parse(req.body || {});
  return ok({ coupon: await Coupon.create(data) }, 201);
}, { role: "admin" }));

// POST { code, items: [{productId, quantity}] } -> { discount, subtotal, total }
// Subtotal is recomputed from DB prices; the client's numbers are never trusted.
r.post("/validate", wrap(async (req) => {
  const { code, items } = req.body || {};
  if (!code || !Array.isArray(items) || items.length === 0) return fail("Enter a coupon code", 400);
  const products = await Product.find({ _id: { $in: items.map((i) => i.productId) } }).lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  let subtotal = 0;
  for (const i of items) {
    const p = byId.get(String(i.productId));
    if (p) subtotal += p.price * Math.max(1, Number(i.quantity) || 1);
  }
  const coupon = await Coupon.findOne({ code: String(code).trim().toUpperCase() }).lean();
  const result = evaluateCoupon(coupon, subtotal);
  if (!result.ok) return fail(result.error, 400);
  return ok({ code: coupon.code, discount: result.discount, subtotal, total: subtotal - result.discount });
}));

r.put("/:id", wrap(async (req) => {
  const body = req.body || {};
  // Quick toggle: { isActive: true/false }
  if (Object.keys(body).length === 1 && "isActive" in body) {
    const c = await Coupon.findByIdAndUpdate(req.params.id, { isActive: !!body.isActive }, { new: true });
    return c ? ok({ coupon: c }) : fail("Coupon not found", 404);
  }
  const data = couponSchema.parse(body);
  const c = await Coupon.findByIdAndUpdate(req.params.id, data, { new: true });
  return c ? ok({ coupon: c }) : fail("Coupon not found", 404);
}, { role: "admin" }));

r.delete("/:id", wrap(async (req) => {
  const c = await Coupon.findByIdAndDelete(req.params.id);
  return c ? ok({ success: true }) : fail("Coupon not found", 404);
}, { role: "admin" }));

export default r;
