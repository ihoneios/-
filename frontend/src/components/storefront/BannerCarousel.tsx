import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, Megaphone } from "lucide-react";
import clsx from "clsx";
import type { AnnouncementBrief, BannerOut } from "@/types";
import { assetUrl } from "@/lib/asset";
import { ImageWithFallback } from "@/components/ui";

export function BannerCarousel({ banners }: { banners: BannerOut[] }) {
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const total = banners.length;

  useEffect(() => {
    if (index >= total) setIndex(0);
  }, [total, index]);

  useEffect(() => {
    if (total <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % total);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [total, paused]);

  if (total === 0) return null;
  const current = banners[Math.min(index, total - 1)];

  const go = (banner: BannerOut) => {
    if (!banner.link_url) return;
    if (/^https?:\/\//.test(banner.link_url)) {
      window.open(banner.link_url, "_blank", "noopener,noreferrer");
    } else {
      navigate(banner.link_url);
    }
  };

  return (
    <div
      className="relative overflow-hidden rounded-card bg-brand-soft shadow-soft"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setPaused(false)}
    >
      <div
        className="flex aspect-[21/9] w-full cursor-pointer sm:aspect-[3/1]"
        onClick={() => go(current)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter") go(current);
        }}
      >
        <ImageWithFallback
          src={assetUrl(current.image_url)}
          alt={current.title}
          className="h-full w-full"
        />
      </div>
      {total > 1 && (
        <>
          <button
            type="button"
            aria-label="上一张"
            className="absolute left-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/25 text-white hover:bg-black/40 sm:flex"
            onClick={() => setIndex((i) => (i - 1 + total) % total)}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="下一张"
            className="absolute right-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/25 text-white hover:bg-black/40 sm:flex"
            onClick={() => setIndex((i) => (i + 1) % total)}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5">
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                aria-label={`第 ${i + 1} 张`}
                onClick={() => setIndex(i)}
                className={clsx(
                  "h-1.5 rounded-full transition-all",
                  i === index ? "w-5 bg-white" : "w-1.5 bg-white/60 hover:bg-white/90",
                )}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function AnnouncementTicker({ announcements }: { announcements: AnnouncementBrief[] }) {
  const navigate = useNavigate();
  const pinned = announcements.filter((a) => a.is_pinned);
  const list = pinned.length > 0 ? pinned : announcements.slice(0, 1);
  if (list.length === 0) return null;
  return (
    <div className="flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-sm shadow-soft">
      <Megaphone className="h-4 w-4 shrink-0 text-brand" />
      <div className="flex-1 overflow-hidden">
        <div className={clsx("flex gap-8 whitespace-nowrap", list.length > 1 && "animate-marquee")}>
          {list.map((a) => (
            <button
              key={a.id}
              type="button"
              className="truncate text-left text-ink hover:text-brand"
              onClick={() => navigate(`/announcements/${a.id}`)}
            >
              {a.title}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
