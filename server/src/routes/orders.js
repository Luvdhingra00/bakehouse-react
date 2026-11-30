import { Router } from "express";
import mongoose from "mongoose";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import Coupon from "../models/Coupon.js";
import User from "../models/User.js";
import InventoryLog from "../models/InventoryLog.js";
import { wrap, ok, fail } from "../lib/api.js";
import { orderSchema, orderStatusSchema } from "../lib/validators.js";
import { evaluateCoupon } from "../lib/coupon.js";

const r = Router();

const NEXT = {
  Pending: ["Confirmed", "Cancelled"],
  Confirmed: ["Preparing", "Cancelled"],
  Preparing: ["Out for Delivery", "Cancelled"],
  "Out for Delivery": ["Delivered", "Cancelled"],
  Delivered: [],
  Cancelled: [],
};

// Put stock + coupon use back when an order is cancelled
async function restoreOrder(order, reason) {
  for (const it of order.items) {
    const updated = await Product.findByIdAndUpdate(it.productId, { $inc: { stock: it.quantity, soldCount: -it.quantity } }, { new: true });
    if (updated) {
      await InventoryLog.create({
        productId: updated._id, productName: updated.name, changeType: "cancel",
        quantityChanged: it.quantity, previousStock: updated.stock - it.quantity, newStock: updated.stock, reason,
      });
    }
  }
  if (order.couponCode) await Coupon.updateOne({ code: order.couponCode, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
}

// Customers: their own orders. Admins: all orders (optional ?status= filter).
r.get("/", wrap(async (req, session) => {
  const filter = session.role === "admin" ? {} : { userId: session.id };
  const status = req.query.status;
  if (status && status !== "All") filter.orderStatus = String(status);
  const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(300).lean();
  return ok({ orders });
}, { role: "user" }));

r.post("/", wrap(async (req, session) => {
  const data = orderSchema.parse(req.body || {});

  // Merge duplicate lines
  const wanted = new Map();
  for (const i of data.items) wanted.set(i.productId, (wanted.get(i.productId) || 0) + i.quantity);

  const ids = [...wanted.keys()];
  if (!ids.every((id) => mongoose.isValidObjectId(id))) return fail("Invalid product in cart", 400);

  const products = await Product.find({ _id: { $in: ids } }).lean();
  if (products.length !== ids.length) return fail("Some products in your cart no longer exist", 400);

  // Price + availability come from the database, never from the client
  let subtotal = 0;
  const items = [];
  for (const p of products) {
    const qty = wanted.get(String(p._id));
    if (!p.isAvailable) return fail(`${p.name} is currently unavailable`, 409);
    if (p.stock < qty) return fail(`Only ${p.stock} left of ${p.name}`, 409);
    subtotal += p.price * qty;
    items.push({ productId: p._id, name: p.name, image: p.image, price: p.price, quantity: qty });
  }

  // Coupon: validate, then atomically claim one use
  let discount = 0;
  let couponCode = "";
  let couponClaimed = false;
  if (data.couponCode) {
    const coupon = await Coupon.findOne({ code: data.couponCode }).lean();
    const result = evaluateCoupon(coupon, subtotal);
    if (!result.ok) return fail(result.error, 400);
    const claimed = await Coupon.findOneAndUpdate(
      { _id: coupon._id, isActive: true, $or: [{ usageLimit: 0 }, { $expr: { $lt: ["$usedCount", "$usageLimit"] } }] },
      { $inc: { usedCount: 1 } }
    );
    if (!claimed) return fail("This coupon has reached its usage limit", 400);
    couponClaimed = true;
    discount = result.discount;
    couponCode = coupon.code;
  }

  // Atomic stock deduction: only succeeds if enough stock remains at this instant.
  // If any line fails, everything already deducted is put back.
  const deducted = [];
  const rollback = async () => {
    for (const d of deducted) await Product.updateOne({ _id: d.productId }, { $inc: { stock: d.quantity, soldCount: -d.quantity } });
    if (couponClaimed) await Coupon.updateOne({ code: couponCode }, { $inc: { usedCount: -1 } });
  };

  for (const it of items) {
    const updated = await Product.findOneAndUpdate(
      { _id: it.productId, isAvailable: true, stock: { $gte: it.quantity } },
      { $inc: { stock: -it.quantity, soldCount: it.quantity } },
      { new: true }
    );
    if (!updated) {
      await rollback();
      return fail(`Sorry, ${it.name} just sold out or doesn't have enough stock`, 409);
    }
    deducted.push({ productId: it.productId, quantity: it.quantity, name: it.name, newStock: updated.stock });
  }

  let order;
  try {
    order = await Order.create({
      userId: session.id, customerName: data.customerName, phone: data.phone, items,
      subtotal, discount, totalAmount: subtotal - discount, couponCode,
      paymentMethod: data.paymentMethod, deliveryAddress: data.deliveryAddress,
    });
  } catch (err) {
    await rollback();
    throw err;
  }

  await InventoryLog.insertMany(
    deducted.map((d) => ({
      productId: d.productId, productName: d.name, changeType: "order",
      quantityChanged: -d.quantity, previousStock: d.newStock + d.quantity, newStock: d.newStock,
      reason: `Order #${order._id.toString().slice(-6).toUpperCase()}`,
    }))
  );

  // Save phone/address on the profile for next time
  await User.updateOne({ _id: session.id }, { phone: data.phone, address: data.deliveryAddress });
  return ok({ order }, 201);
}, { role: "user" }));

r.get("/:id", wrap(async (req, session) => {
  const order = await Order.findById(req.params.id).lean();
  if (!order || (session.role !== "admin" && String(order.userId) !== session.id)) return fail("Order not found", 404);
  return ok({ order });
}, { role: "user" }));

// Admin: change orderStatus / paymentStatus.  Customer: { orderStatus: "Cancelled" } on their own early orders.
r.patch("/:id", wrap(async (req, session) => {
  const body = orderStatusSchema.parse(req.body || {});
  const order = await Order.findById(req.params.id);
  if (!order) return fail("Order not found", 404);

  const isAdmin = session.role === "admin";
  if (!isAdmin) {
    if (String(order.userId) !== session.id) return fail("Order not found", 404);
    if (body.orderStatus !== "Cancelled" || body.paymentStatus) return fail("You can only cancel your order", 403);
    if (!["Pending", "Confirmed"].includes(order.orderStatus)) return fail("This order can no longer be cancelled", 400);
  }

  if (body.orderStatus && body.orderStatus !== order.orderStatus) {
    if (!NEXT[order.orderStatus].includes(body.orderStatus))
      return fail(`Cannot change status from ${order.orderStatus} to ${body.orderStatus}`, 400);

    if (body.orderStatus === "Cancelled") {
      // Guard against double-restore if two requests race
      const claimed = await Order.findOneAndUpdate({ _id: order._id, orderStatus: { $ne: "Cancelled" } }, { orderStatus: "Cancelled" }, { new: true });
      if (!claimed) return fail("Order is already cancelled", 400);
      await restoreOrder(order, `Cancelled order #${order._id.toString().slice(-6).toUpperCase()}`);
      order.orderStatus = "Cancelled";
      if (order.paymentStatus === "Paid") order.paymentStatus = "Refunded";
    } else {
      order.orderStatus = body.orderStatus;
      if (body.orderStatus === "Delivered" && order.paymentMethod === "COD") order.paymentStatus = "Paid";
    }
  }
  if (isAdmin && body.paymentStatus) order.paymentStatus = body.paymentStatus;

  await order.save();
  return ok({ order });
}, { role: "user" }));

export default r;
