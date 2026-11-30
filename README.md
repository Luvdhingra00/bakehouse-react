# 🧁 BakeHouse — React (MERN) version

The same BakeHouse bakery inventory & online ordering system, built as a classic **React (Vite) single-page app** with a separate **Node + Express API**.

**Stack:** React 18 · Vite · React Router · Tailwind CSS · React Hook Form + Zod · Recharts · Lucide · Node.js · Express · MongoDB + Mongoose · JWT (httpOnly cookie) · bcrypt · Cloudinary (optional)

```
bakehouse-react/
  client/   React app (Vite)       → http://localhost:5173
  server/   Express REST API       → http://localhost:5000
```

## Requirements
- Node.js **20.6+**
- MongoDB (local, or a free Atlas cluster — the same one you used for the Next.js version works)

## 1. Set up the API
```bash
cd server
npm install
cp .env.example .env        # then edit .env
npm run seed                # admin, demo customer, 14 products, 3 coupons
npm run dev                 # API on http://localhost:5000
```
`server/.env`:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Your MongoDB connection string (same value as `MONGODB_URI` in the Next.js `.env.local`) |
| `JWT_SECRET` | Long random string |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Seeded admin login (default `admin@bakehouse.com` / `Admin@12345`) |
| `PORT` | API port (default 5000) |
| `CLIENT_URL` | Where the React app runs (CORS), default `http://localhost:5173` |
| `CLOUDINARY_*` | Optional, enables image upload |

Using the same database as the Next.js app? The seed is safe to re-run — it won't duplicate products.

## 2. Run the React app
Open a **second terminal**:
```bash
cd client
npm install
npm run dev                 # http://localhost:5173
```
In development Vite proxies `/api` to the Express server, so cookies just work. You need **both** terminals running.

## Logins
- Admin: `admin@bakehouse.com` / `Admin@12345` → `/admin`
- Customer: `customer@bakehouse.com` / `Customer@123`

## What changed vs. the Next.js version
| Next.js | React + Express |
| --- | --- |
| `app/api/**/route.js` | `server/src/routes/*.js` (same endpoints, same logic) |
| `middleware.js` + server layout guards | `ProtectedRoute` component (the API still re-checks roles on every request) |
| Server-rendered home page | Client page fetching new `GET /api/home` |
| `next/link`, `next/image`, `next/navigation` | `react-router-dom`, `<img>` (`components/ui/Img.jsx`), router hooks |
| `next/font` | Google Fonts link in `client/index.html` |

Pages, admin dashboard, styling, stock safety, coupon rules and order workflow are unchanged.

## Deploying
- **API** (Render, Railway, etc.): root `server`, start `npm start`, set the env vars above plus `NODE_ENV=production`, `CLIENT_URL=<your client URL>` and, if the client is on a different domain, `CROSS_SITE=1` (cookies then use `SameSite=None; Secure`).
- **Client** (Vercel, Netlify): root `client`, build `npm run build`, output `dist`, env `VITE_API_URL=<your API URL>`. Add a rewrite of all paths to `/index.html` so deep links like `/shop` work (Vercel: `client/vercel.json` is included).

## API overview
`/api/auth/*` · `/api/products` · `/api/orders` · `/api/coupons` · `/api/admin/{stats,analytics,customers,inventory-logs}` · `/api/home` · `/api/newsletter` · `/api/contact` · `/api/upload`
