import { useState } from "react";
import { Check, Copy } from "lucide-react";
import toast from "react-hot-toast";

// Click-to-copy coupon code
export default function CopyCoupon({ code }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Fallback for browsers/contexts without the Clipboard API
      const el = document.createElement("textarea");
      el.value = code;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopied(true);
    toast.success(`Code ${code} copied!`);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      type="button"
      onClick={copy}
      title="Click to copy"
      className="mt-4 inline-flex items-center gap-2 rounded-full border border-dashed border-cocoa-400 px-3 py-1 text-xs font-semibold text-cocoa-500 transition hover:bg-white"
    >
      Use code {code}
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}
