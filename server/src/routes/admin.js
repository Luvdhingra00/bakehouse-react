import { Router } from "express";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import User from "../models/User.js";
import InventoryLog from "../models/InventoryLog.js";
import { wrap, ok } from "../lib/api.js";

const r = Router();
const TZ = "Asia/Kolkata";

r.get("/stats", wrap(async () => {
  const now = new Date();
  const since = new Date(now.getTime() - 14 * 86400000);

  const [totalProducts, totalOrders, pendingOrders, totalCustomers, lowStock, revenueAgg, salesAgg, recentOrders, topProducts, activity] =
    await Promise.all([
      Product.countDocuments(),
      Order.countDocuments(),
      Order.countDocuments({ orderStatus: "Pending" }),
      User.countDocuments({ role: "customer" }),
      Product.find({ $expr: { $lte: ["$stock", "$minimumStock"] } }).sort({ stock: 1 }).limit(8).lean(),
      Order.aggregate([{ $match: { orderStatus: { $ne: "Cancelled" } } }, { $group: { _id: null, total: { $sum: "$totalAmount" } } }]),
      Order.aggregate([
        { $match: { orderStatus: { $ne: "Cancelled" }, createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: TZ } }, revenue: { $sum: "$totalAmount" }, orders: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Order.find().sort({ createdAt: -1 }).limit(6).lean(),
      Product.find({ soldCount: { $gt: 0 } }).sort({ soldCount: -1 }).limit(5).select("name soldCount price image").lean(),
      InventoryLog.find().sort({ createdAt: -1 }).limit(8).lean(),
    ]);

  // Fill missing days with zero so the chart has no gaps
  const map = new Map(salesAgg.map((d) => [d._id, d]));
  const sales = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
    sales.push({ date: key, revenue: map.get(key)?.revenue || 0, orders: map.get(key)?.orders || 0 });
  }

  return ok({
    stats: { totalProducts, totalOrders, totalRevenue: revenueAgg[0]?.total || 0, pendingOrders, lowStockCount: lowStock.length, totalCustomers },
    sales, recentOrders, topProducts, lowStock, activity,
  });
}, { role: "admin" }));

// ?range=daily (last 30 days) | monthly (last 12 months)
r.get("/analytics", wrap(async (req) => {
  const range = req.query.range === "monthly" ? "monthly" : "daily";
  const days = range === "monthly" ? 365 : 30;
  const since = new Date(Date.now() - days * 86400000);
  const fmt = range === "monthly" ? "%Y-%m" : "%Y-%m-%d";

  const [series, statusCounts, bestSellers, inventory] = await Promise.all([
    Order.aggregate([
      { $match: { orderStatus: { $ne: "Cancelled" }, createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: fmt, date: "$createdAt", timezone: TZ } }, revenue: { $sum: "$totalAmount" }, orders: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Order.aggregate([{ $group: { _id: "$orderStatus", count: { $sum: 1 } } }]),
    Product.find({ soldCount: { $gt: 0 } }).sort({ soldCount: -1 }).limit(8).select("name soldCount price category").lean(),
    Product.aggregate([
      {
        $group: {
          _id: null,
          totalUnits: { $sum: "$stock" },
          stockValue: { $sum: { $multiply: ["$stock", "$price"] } },
          outOfStock: { $sum: { $cond: [{ $lte: ["$stock", 0] }, 1, 0] } },
          lowStock: { $sum: { $cond: [{ $and: [{ $gt: ["$stock", 0] }, { $lte: ["$stock", "$minimumStock"] }] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const expiring = await Product.find({ expiryDate: { $ne: null, $lte: new Date(Date.now() + 3 * 86400000) } })
    .sort({ expiryDate: 1 }).select("name expiryDate stock").limit(10).lean();

  return ok({
    series: series.map((s) => ({ label: s._id, revenue: s.revenue, orders: s.orders })),
    statusCounts: statusCounts.map((s) => ({ status: s._id, count: s.count })),
    bestSellers,
    inventory: inventory[0] || { totalUnits: 0, stockValue: 0, outOfStock: 0, lowStock: 0 },
    expiring,
  });
}, { role: "admin" }));

r.get("/customers", wrap(async () => {
  const [users, agg] = await Promise.all([
    User.find({ role: "customer" }).sort({ createdAt: -1 }).lean(),
    Order.aggregate([
      { $match: { orderStatus: { $ne: "Cancelled" } } },
      { $group: { _id: "$userId", orders: { $sum: 1 }, spent: { $sum: "$totalAmount" }, last: { $max: "$createdAt" } } },
    ]),
  ]);
  const byUser = new Map(agg.map((a) => [String(a._id), a]));
  const customers = users.map((u) => ({
    id: u._id, name: u.name, email: u.email, phone: u.phone, address: u.address, joined: u.createdAt,
    totalOrders: byUser.get(String(u._id))?.orders || 0,
    totalSpent: byUser.get(String(u._id))?.spent || 0,
    lastOrder: byUser.get(String(u._id))?.last || null,
  }));
  return ok({ customers });
}, { role: "admin" }));

r.get("/inventory-logs", wrap(async (req) => {
  const productId = req.query.productId;
  const logs = await InventoryLog.find(productId ? { productId: String(productId) } : {}).sort({ createdAt: -1 }).limit(50).lean();
  return ok({ logs });
}, { role: "admin" }));

export default r;
