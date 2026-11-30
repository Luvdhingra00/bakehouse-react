import { Router } from "express";
import Product from "../models/Product.js";
import InventoryLog from "../models/InventoryLog.js";
import { wrap, ok, fail } from "../lib/api.js";
import { productSchema, stockUpdateSchema } from "../lib/validators.js";
import { getSession } from "../lib/auth.js";

const r = Router();

const SORTS = {
  newest: { createdAt: -1 },
  "price-asc": { price: 1 },
  "price-desc": { price: -1 },
  popular: { soldCount: -1 },
  name: { name: 1 },
  "stock-asc": { stock: 1 },
};

r.get("/", wrap(async (req) => {
  const sp = req.query;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const category = sp.category;
  const sort = SORTS[sp.sort] || SORTS.newest;
  const limit = Math.min(Number(sp.limit) || 100, 200);

  const session = await getSession(req);
  const isAdmin = session?.role === "admin";

  const filter = {};
  // Customers only see available products. Admins can see everything.
  if (!isAdmin || sp.all !== "1") filter.isAvailable = true;
  if (category && category !== "All") filter.category = String(category);
  if (q) filter.name = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  if (sp.lowStock === "1" && isAdmin) filter.$expr = { $lte: ["$stock", "$minimumStock"] };

  const products = await Product.find(filter).sort(sort).limit(limit).lean();
  return ok({ products });
}));

r.post("/", wrap(async (req) => {
  const data = productSchema.parse(req.body || {});
  const product = await Product.create(data);
  if (product.stock > 0) {
    await InventoryLog.create({
      productId: product._id, productName: product.name, changeType: "set",
      quantityChanged: product.stock, previousStock: 0, newStock: product.stock, reason: "Initial stock",
    });
  }
  return ok({ product }, 201);
}, { role: "admin" }));

r.get("/:id", wrap(async (req) => {
  const product = await Product.findById(req.params.id).lean();
  if (!product) return fail("Product not found", 404);
  return ok({ product });
}));

r.put("/:id", wrap(async (req) => {
  const data = productSchema.parse(req.body || {});
  const existing = await Product.findById(req.params.id);
  if (!existing) return fail("Product not found", 404);
  const prevStock = existing.stock;
  Object.assign(existing, data);
  await existing.save();
  if (prevStock !== existing.stock) {
    await InventoryLog.create({
      productId: existing._id, productName: existing.name, changeType: "set",
      quantityChanged: existing.stock - prevStock, previousStock: prevStock, newStock: existing.stock, reason: "Edited product",
    });
  }
  return ok({ product: existing });
}, { role: "admin" }));

r.delete("/:id", wrap(async (req) => {
  const product = await Product.findByIdAndDelete(req.params.id);
  if (!product) return fail("Product not found", 404);
  return ok({ success: true });
}, { role: "admin" }));

// Atomic stock adjustment so two admins (or an admin and a customer order) can't overwrite each other.
r.patch("/:id/stock", wrap(async (req) => {
  const { mode, quantity, reason } = stockUpdateSchema.parse(req.body || {});
  const id = req.params.id;
  let updated;
  if (mode === "add") {
    updated = await Product.findByIdAndUpdate(id, { $inc: { stock: quantity } }, { new: true });
  } else if (mode === "remove") {
    updated = await Product.findOneAndUpdate({ _id: id, stock: { $gte: quantity } }, { $inc: { stock: -quantity } }, { new: true });
    if (!updated) {
      const exists = await Product.exists({ _id: id });
      return fail(exists ? "Cannot remove more than the current stock" : "Product not found", exists ? 400 : 404);
    }
  } else {
    updated = await Product.findByIdAndUpdate(id, { $set: { stock: quantity } }, { new: true });
  }
  if (!updated) return fail("Product not found", 404);

  const newStock = updated.stock;
  const previousStock = mode === "add" ? newStock - quantity : mode === "remove" ? newStock + quantity : null;
  await InventoryLog.create({
    productId: updated._id, productName: updated.name, changeType: mode,
    quantityChanged: mode === "set" ? newStock : mode === "add" ? quantity : -quantity,
    previousStock: previousStock ?? 0, newStock, reason,
  });
  return ok({ product: updated });
}, { role: "admin" }));

export default r;
