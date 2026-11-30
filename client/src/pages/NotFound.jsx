import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="container-x py-24 text-center">
      <p className="font-display text-7xl text-blush-500">404</p>
      <h1 className="mt-4 text-3xl">This page isn't on our menu</h1>
      <p className="mt-2 text-cocoa-400">The page you're looking for doesn't exist.</p>
      <Link to="/" className="btn-primary mt-8">Back to home</Link>
    </div>
  );
}
