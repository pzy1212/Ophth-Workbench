"use client";

import { useSyncExternalStore } from "react";

/* 现在的时刻（上海时区的小时数），每分钟刷新一次；服务端渲染时不画“现在”这条线。 */
const minuteSubscribers = new Set<() => void>();
let minuteTimer: ReturnType<typeof setInterval> | undefined;
function subscribeMinute(callback: () => void) {
  minuteSubscribers.add(callback);
  if (!minuteTimer) minuteTimer = setInterval(() => minuteSubscribers.forEach((cb) => cb()), 60_000);
  return () => {
    minuteSubscribers.delete(callback);
    if (!minuteSubscribers.size && minuteTimer) { clearInterval(minuteTimer); minuteTimer = undefined; }
  };
}
export function shanghaiHours(value: number | string) {
  const date = new Date(value);
  const shanghai = new Date(date.getTime() + 8 * 3_600_000);
  return shanghai.getUTCHours() + shanghai.getUTCMinutes() / 60;
}
function currentMinute() {
  return Math.floor(Date.now() / 60_000);
}
export function useNowMinute() {
  return useSyncExternalStore(subscribeMinute, currentMinute, () => null);
}

