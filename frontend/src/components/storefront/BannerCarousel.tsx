import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import type { BannerLinkType, BannerOut, BannerTheme } from "@/types";

const CTA_LABEL: Record<BannerLinkType, string> = {
  page: "去看看",
  product: "查看商品",
  category: "去逛逛",
  presale: "进入预售专区",
  external: "查看详情",
};

const THEME_STYLE: Record<BannerTheme, string> = {
  A: "linear-gradient(120deg,#231E55 0%,#3B2FA8 45%,#6C5CE7 78%,#FF5C93 130%)",
  B: "linear-gradient(120deg,#9D2C5B 0%,#E0554A 55%,#F5A623 115%)",
  C: "linear-gradient(120deg,#0B4F6C 0%,#1D4ED8 55%,#7C3AED 115%)",
};

/**
 * 首页轮播（v3.0 BannerOut：无 image_url，由 theme A/B/C 决定渐变主视觉）。
 * 自动播放 5.5s，悬停 / 聚焦 / 页面隐藏时暂停。
 */
export function BannerCarousel({ banners }: { banners: BannerOut[] }) {
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const total = banners.length;

  useEffect(() => {
    if (index >= total) setIndex(0);
  }, [index, total]);

  useEffect(() => {
    if (total <= 1 || paused) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % total);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [total, paused]);

  if (total === 0) return null;

  const go = (banner: BannerOut) => {
    if (/^https?:\/\//.test(banner.link_url)) {
      window.open(banner.link_url, "_blank", "noopener,noreferrer");
    } else if (banner.link_url) {
      navigate(banner.link_url);
    }
  };

  return (
    <section
      className="hero"
      aria-label="首页轮播"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {banners.map((banner, i) => (
        <div
          key={banner.id}
          className={`hero-slide${i === index ? " active" : ""}`}
          style={{ background: THEME_STYLE[banner.theme] ?? THEME_STYLE.A }}
          aria-hidden={i !== index}
        >
          <div className="hero-deco" aria-hidden="true" />
          <div className="hero-copy">
            {banner.eyebrow && (
              <span className="eyebrow">
                <Sparkles size={13} /> {banner.eyebrow}
              </span>
            )}
            <h1>{banner.title}</h1>
            {banner.sub_copy && <p>{banner.sub_copy}</p>}
            {banner.link_url && (
              <button className="btn" type="button" onClick={() => go(banner)} tabIndex={i === index ? 0 : -1}>
                {CTA_LABEL[banner.link_type] ?? "去看看"} <ArrowRight size={16} />
              </button>
            )}
          </div>
        </div>
      ))}
      {total > 1 && (
        <>
          <button
            type="button"
            className="hero-arrow prev"
            aria-label="上一张"
            onClick={() => setIndex((i) => (i - 1 + total) % total)}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="hero-arrow next"
            aria-label="下一张"
            onClick={() => setIndex((i) => (i + 1) % total)}
          >
            <ChevronRight size={18} />
          </button>
          <div className="hero-dots">
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                className={i === index ? "active" : ""}
                aria-label={`第 ${i + 1} 张`}
                aria-current={i === index}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
