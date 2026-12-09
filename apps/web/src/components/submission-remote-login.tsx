"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";

const endpoint = "/api/sync/submissions/remote-login";
const keys = new Set(["Tab", "Enter", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);
const errors: Record<string, string> = {
  remote_busy: "投稿后台正在处理任务或已有登录窗口，请稍后重试。",
  remote_expired: "远程登录窗口已关闭，请重新连接。",
  remote_navigation: "正在跳转到 Springer Nature 或 ORCID，请稍等。",
  browser_unavailable: "专用浏览器暂不可用，请重新连接。",
  unauthorized: "请重新登录 Workbench 私人服务。",
};

type Session = { id: string; width: number; height: number };
type Input = { type: "click"; x: number; y: number } | { type: "scroll"; x: number; y: number; deltaY: number } | { type: "key"; key: string } | { type: "text"; text: string };

const limitScroll = (value: number) => Math.max(-900, Math.min(900, Math.round(value)));

function framePoint(image: HTMLImageElement, session: Session, clientX: number, clientY: number) {
  const area = image.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(session.width - 1, Math.floor((clientX - area.left) * session.width / area.width))),
    y: Math.max(0, Math.min(session.height - 1, Math.floor((clientY - area.top) * session.height / area.height))),
  };
}

function request(body: object, keepalive = false) {
  return fetch(endpoint, {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), keepalive,
  });
}

async function errorCode(response: Response): Promise<string> {
  const result = await response.json().catch(() => null);
  return typeof result?.error === "string" ? result.error : "remote_unavailable";
}

function sendCancel(id: string) {
  void request({ action: "cancel", id }, true).catch(() => undefined);
}

export function SubmissionRemoteLogin({ disabled, onQueued }: { disabled: boolean; onQueued: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const imageElement = useRef<HTMLImageElement>(null);
  const keyboard = useRef<HTMLTextAreaElement>(null);
  const gesture = useRef<{ id: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const active = useRef<Session | null>(null);
  const generation = useRef(0);
  const picture = useRef("");
  const inputs = useRef<Input[]>([]);
  const wake = useRef<(() => void) | null>(null);
  const finishing = useRef(false);
  const onQueuedRef = useRef(onQueued);
  const [session, setSession] = useState<Session | null>(null);
  const [frame, setFrame] = useState("");
  const [hostname, setHostname] = useState("");
  const [cookieChoice, setCookieChoice] = useState(false);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => { onQueuedRef.current = onQueued; }, [onQueued]);

  const queueInput = useCallback((input: Input) => {
    if (!active.current || finishing.current) return;
    const last = inputs.current.at(-1);
    if (input.type === "scroll" && last?.type === "scroll") {
      inputs.current[inputs.current.length - 1] = { ...input, deltaY: limitScroll(last.deltaY + input.deltaY) };
    } else {
      inputs.current.push(input);
    }
    wake.current?.();
  }, []);

  const scrollAt = useCallback((delta: number, clientX: number, clientY: number) => {
    const image = imageElement.current;
    const remote = active.current;
    if (!image?.naturalWidth || !remote) return;
    const deltaY = limitScroll(delta * remote.height / image.getBoundingClientRect().height);
    if (deltaY) queueInput({ type: "scroll", ...framePoint(image, remote, clientX, clientY), deltaY });
  }, [queueInput]);

  useEffect(() => {
    const target = viewport.current;
    if (!session || !target) return;
    function wheel(event: WheelEvent) {
      if (!imageElement.current?.naturalWidth || finishing.current) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? target!.clientHeight : 1;
      scrollAt(event.deltaY * unit, event.clientX, event.clientY);
    }
    target.addEventListener("wheel", wheel, { passive: false });
    return () => target.removeEventListener("wheel", wheel);
  }, [scrollAt, session]);

  useEffect(() => {
    function release() {
      generation.current += 1;
      if (active.current) sendCancel(active.current.id);
      active.current = null;
      if (picture.current) URL.revokeObjectURL(picture.current);
    }
    window.addEventListener("pagehide", release);
    return () => { window.removeEventListener("pagehide", release); release(); };
  }, []);

  function reset() {
    generation.current += 1;
    if (active.current) sendCancel(active.current.id);
    active.current = null;
    inputs.current = [];
    gesture.current = null;
    suppressClick.current = false;
    finishing.current = false;
    if (picture.current) URL.revokeObjectURL(picture.current);
    picture.current = "";
    setSession(null);
    setFrame("");
    setHostname("");
    setCookieChoice(false);
    setChecking(false);
    setStarting(false);
    setError("");
  }

  async function start() {
    reset();
    if (!dialog.current?.open) dialog.current?.showModal();
    const opened = generation.current;
    setStarting(true);
    try {
      const response = await request({ action: "start" });
      if (!response.ok) throw new Error(await errorCode(response));
      const next = await response.json() as Session;
      if (typeof next.id !== "string" || !Number.isInteger(next.width) || !Number.isInteger(next.height)) throw new Error("remote_unavailable");
      if (opened !== generation.current) { sendCancel(next.id); return; }
      active.current = next;
      setSession(next);
    } catch (failure) {
      if (opened === generation.current) setError(errors[(failure as Error).message] ?? "远程登录暂不可用，请重试。");
    } finally {
      if (opened === generation.current) setStarting(false);
    }
  }

  useEffect(() => {
    if (!session) return;
    const { id } = session;
    let stopped = false;
    let timer: number;
    let running = false;
    let repaint = false;
    const current = () => !stopped && active.current?.id === id;
    function schedule(delay: number) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void tick(), delay);
    }
    wake.current = () => { if (current() && !running) schedule(0); };
    async function tick() {
      running = true;
      let retry = false;
      try {
        if (inputs.current.length && !repaint) {
          const length = inputs.current[0]?.type === "text" && inputs.current[0].text.length > 16 ? 1 : 6;
          const batch = inputs.current.splice(0, length);
          const response = await request({ action: "input", id, inputs: batch });
          if (!response.ok) throw new Error(await errorCode(response));
          repaint = true;
        } else if (finishing.current && !inputs.current.length) {
          const response = await request({ action: "finish", id });
          if (!response.ok) throw new Error(await errorCode(response));
          if (!current()) return;
          active.current = null;
          dialog.current?.close();
          onQueuedRef.current();
          return;
        } else {
          const response = await request({ action: "frame", id });
          if (!response.ok) throw new Error(await errorCode(response));
          const image = await response.blob();
          if (!current()) return;
          const nextPicture = URL.createObjectURL(image);
          if (picture.current) URL.revokeObjectURL(picture.current);
          picture.current = nextPicture;
          setFrame(nextPicture);
          setHostname(response.headers.get("X-Workbench-Provider-Host") ?? "");
          setCookieChoice(response.headers.get("X-Workbench-Cookie-Choice") === "required");
          repaint = false;
        }
        if (current()) setError("");
      } catch (failure) {
        if (!current()) return;
        const code = (failure as Error).message;
        setError(errors[code] ?? "远程登录连接中断，请重试。");
        retry = true;
        repaint = true;
        if (finishing.current || !["remote_busy", "remote_navigation"].includes(code)) {
          sendCancel(id);
          active.current = null;
          if (picture.current) URL.revokeObjectURL(picture.current);
          picture.current = "";
          setFrame("");
          setHostname("");
          setCookieChoice(false);
          setSession(null);
          setChecking(false);
          return;
        }
      } finally {
        running = false;
        if (current()) schedule(retry ? 300 : repaint || finishing.current || inputs.current.length ? 20 : 400);
      }
    }
    schedule(0);
    return () => { stopped = true; wake.current = null; window.clearTimeout(timer); };
  }, [session]);

  function captureText(target: HTMLTextAreaElement) {
    const value = target.value;
    target.value = "";
    if (value && value.length <= 512 && !/[\u0000-\u001f\u007f]/u.test(value)) queueInput({ type: "text", text: value });
  }

  function type(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); cancelButton.current?.focus(); return; }
    if (!session || checking || event.nativeEvent.isComposing) return;
    const modified = event.ctrlKey || event.metaKey;
    if (modified && ["a", "z"].includes(event.key.toLowerCase())) {
      event.preventDefault();
      queueInput({ type: "key", key: `Control+${event.key.toLowerCase()}` });
    } else if (!modified && !event.altKey && keys.has(event.key)) {
      event.preventDefault();
      queueInput({ type: "key", key: event.key === "Tab" && event.shiftKey ? "Shift+Tab" : event.key });
    } else if (event.target !== keyboard.current && !modified && !event.altKey && [...event.key].length === 1) {
      event.preventDefault();
      queueInput({ type: "text", text: event.key });
    }
  }

  function click(event: MouseEvent<HTMLDivElement>) {
    const image = imageElement.current;
    if (!session || !image?.naturalWidth || checking || suppressClick.current) return;
    (cookieChoice ? event.currentTarget : keyboard.current)?.focus({ preventScroll: true });
    queueInput({ type: "click", ...framePoint(image, session, event.clientX, event.clientY) });
  }

  function startTouch(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    if (event.pointerType !== "touch") return;
    gesture.current = { id: event.pointerId, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveTouch(event: PointerEvent<HTMLDivElement>) {
    const touch = gesture.current;
    if (touch?.id !== event.pointerId) return;
    const delta = touch.y - event.clientY;
    if (!touch.moved && Math.abs(delta) < 8) return;
    touch.y = event.clientY;
    touch.moved = true;
    suppressClick.current = true;
    scrollAt(delta, event.clientX, event.clientY);
  }

  return (
    <>
      <button className="btn btn-sm btn-line" type="button" disabled={disabled} onClick={() => void start()}>远程登录</button>
      <dialog ref={dialog} className="sub-remote-dialog" aria-labelledby="sub-remote-title" onClose={reset}>
        <header className="w-h"><h3 id="sub-remote-title">Springer Nature 远程登录</h3></header>
        <p className="sub">在下方 Springer Nature 页面登录。使用 Esc 可离开远程画面。</p>
        {hostname ? <div className="sub-remote-host">{hostname}</div> : null}
        {cookieChoice ? <p className="pl-warn" role="status">请先在画面中选择 Cookie 偏好，再点击邮箱输入框。</p> : null}
        {session ? (
          <div ref={viewport} className="sub-remote-view" role="application" aria-label="Springer Nature 登录画面" tabIndex={0}
            style={{ aspectRatio: `${session.width} / ${session.height}` }} onClick={click} onKeyDown={type}
            onPointerDown={startTouch} onPointerMove={moveTouch}
            onPointerUp={() => { gesture.current = null; }} onPointerCancel={() => { gesture.current = null; }}
            onPaste={(event) => {
              if (checking) return;
              event.preventDefault();
              const value = event.clipboardData.getData("text");
              if (value && value.length <= 512 && !/[\u0000-\u001f\u007f]/u.test(value)) queueInput({ type: "text", text: value });
            }}>
            <textarea ref={keyboard} className="sub-remote-keyboard" tabIndex={-1} aria-label="远程键盘输入"
              autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              onInput={(event) => { if (!(event.nativeEvent as InputEvent).isComposing) captureText(event.currentTarget); }}
              onCompositionEnd={(event) => {
                const target = event.currentTarget;
                queueMicrotask(() => captureText(target));
              }} />
            {frame ? (
              // eslint-disable-next-line @next/next/no-img-element -- The private viewport uses an in-memory blob URL.
              <img ref={imageElement} src={frame} alt="Springer Nature 登录页面" draggable={false} />
            ) : <p role="status">正在加载登录画面…</p>}
          </div>
        ) : null}
        {starting ? <p role="status">正在打开专用浏览器…</p> : null}
        {error ? <p className="pl-warn" role="status">{error}</p> : null}
        <div className="form-actions">
          <button ref={cancelButton} className="btn btn-ghost" type="button" onClick={() => dialog.current?.close()}>取消</button>
          {session && frame ? <button className="btn btn-primary" type="button" disabled={checking} onClick={() => { finishing.current = true; setChecking(true); wake.current?.(); }}>{checking ? "正在安排检查…" : "已登录，检查稿件"}</button> : null}
          {!session && !starting && error ? <button className="btn btn-primary" type="button" onClick={() => void start()}>重试</button> : null}
        </div>
      </dialog>
    </>
  );
}
