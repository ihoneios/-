import { useEffect, useRef, useState } from "react";

/**
 * 支付倒计时：以服务端返回的 server_time 与 expire_at 为基准，本地每秒递减。
 * 返回剩余秒数（>=0）。
 */
export function useCountdown(expireAt: string | null | undefined, serverTime: string | null | undefined): number {
  const skewRef = useRef(0);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    if (!expireAt) {
      setRemaining(0);
      return;
    }
    const expireMs = new Date(expireAt).getTime();
    const serverMs = serverTime ? new Date(serverTime).getTime() : Date.now();
    skewRef.current = Date.now() - serverMs;
    const calc = () => Math.max(0, Math.ceil((expireMs - (Date.now() - skewRef.current)) / 1000));
    setRemaining(calc());
    const timer = window.setInterval(() => setRemaining(calc()), 500);
    return () => window.clearInterval(timer);
  }, [expireAt, serverTime]);

  return remaining;
}
