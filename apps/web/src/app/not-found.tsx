import { ArrowLeft } from "lucide-react";
import Link from "next/link";

export default function NotFound() {
  return (
    <section className="route-state route-state--center" aria-labelledby="not-found-title">
      <h1 id="not-found-title">没有找到这个页面</h1>
      <Link className="primary-button" href="/">
        <ArrowLeft size={16} aria-hidden="true" /> 返回 Today
      </Link>
    </section>
  );
}
