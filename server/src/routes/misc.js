import { Router } from "express";
import multer from "multer";
import crypto from "crypto";
import { z } from "zod";
import Product from "../models/Product.js";
import Coupon from "../models/Coupon.js";
import Subscriber from "../models/Subscriber.js";
import Message from "../models/Message.js";
import { wrap, ok, fail } from "../lib/api.js";

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Public data for the home page (the Next.js version did this in a server component)
r.get("/home", wrap(async () => {
  const [featured, bestSellers, coupons] = await Promise.all([
    Product.find({ isAvailable: true }).sort({ rating: -1, createdAt: -1 }).limit(4).lean(),
    Product.find({ isAvailable: true }).sort({ soldCount: -1 }).limit(4).lean(),
    Coupon.find({ isActive: true, $or: [{ expiryDate: null }, { expiryDate: { $gt: new Date() } }] }).sort({ createdAt: -1 }).limit(3).lean(),
  ]);
  return ok({ featured, bestSellers, coupons });
}));

r.post("/newsletter", wrap(async (req) => {
  const { email } = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email") }).parse(req.body || {});
  await Subscriber.updateOne({ email }, { email }, { upsert: true });
  return ok({ success: true });
}));

r.post("/contact", wrap(async (req) => {
  const data = z.object({
    name: z.string().trim().min(2, "Name is required").max(80),
    email: z.string().trim().email("Enter a valid email"),
    message: z.string().trim().min(10, "Message is too short").max(1000),
  }).parse(req.body || {});
  await Message.create(data);
  return ok({ success: true }, 201);
}));

// Optional Cloudinary upload. If the env vars are missing the UI falls back to pasting an image URL.
r.post("/upload", (req, res, next) => {
  upload.single("file")(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "Image must be under 5 MB" : "Upload failed" });
    next();
  });
}, wrap(async (req) => {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const key = process.env.CLOUDINARY_API_KEY;
  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud || !key || !secret) return fail("Image upload isn't configured. Paste an image URL instead.", 501);

  const file = req.file;
  if (!file) return fail("No file provided", 400);
  if (!file.mimetype?.startsWith("image/")) return fail("Only image files are allowed", 400);

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = "bakehouse";
  const signature = crypto.createHash("sha1").update(`folder=${folder}&timestamp=${timestamp}${secret}`).digest("hex");

  const body = new FormData();
  body.append("file", new Blob([file.buffer], { type: file.mimetype }), file.originalname);
  body.append("api_key", key);
  body.append("timestamp", String(timestamp));
  body.append("folder", folder);
  body.append("signature", signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: "POST", body });
  const data = await res.json();
  if (!res.ok) return fail(data?.error?.message || "Upload failed", 502);
  return ok({ url: data.secure_url });
}, { role: "admin" }));

export default r;
