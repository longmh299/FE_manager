// src/pages/ManualCreatePage.tsx
// ✅ Tạo HDSD bằng cách trò chuyện với AI (Tài liệu → File HDSD → "+ Tạo HDSD").
//  1. Kể từng bước + gửi ảnh chụp từng bước (ảnh tải lên R2 ngay khi chọn).
//  2. Mỗi lượt AI trả lời ngắn và cập nhật bản HDSD (cột phải / tab "Bản soạn").
//  3. Sửa tay trên bản soạn (in đậm, bảng, chèn / thay ảnh...). Chat tiếp thì AI giữ các chỗ đã sửa.
//  4. Bấm "Lưu vào File HDSD" -> tạo file Word theo mẫu công ty, đưa sang danh sách File HDSD.
//  Nháp (cuộc trò chuyện + bản soạn) lưu tạm trên trình duyệt, lỡ tải lại trang vẫn còn.
import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api/client";
import ManualPanel, { aiToHtml, type AiManual } from "../components/translate/ManualPanel";
import { imageToBase64 } from "../utils/translateDoc";

type Msg = { role: "user" | "assistant"; text: string; images: number[] };
type Img = { key: string; url: string };
type Saved = { draftId: string; messages: Msg[]; images: string[]; html: string };

const STORE = "hdsd-chat-draft";
const GREETING =
  "Chào bạn! Mình sẽ cùng bạn soạn hướng dẫn sử dụng. Cho mình biết tên / model máy, rồi kể lần lượt từng bước và gửi kèm ảnh chụp bước đó nhé (bấm 📷 để chọn ảnh).";

const newId = () => `hdsd-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
function errMsg(e: unknown) {
  const err = e as { message?: string; response?: { data?: { message?: string } } };
  return err?.response?.data?.message || err?.message || "Có lỗi xảy ra";
}
function loadSaved(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || "null");
    return v && typeof v.draftId === "string" && Array.isArray(v.messages) ? v : null;
  } catch {
    return null;
  }
}

/** Bản soạn (HTML) -> chữ gửi AI; ảnh ghi [Ảnh k]. Ảnh tự chèn trên bản soạn (chưa có trong danh sách) được thêm vào cuối danh sách */
function htmlToText(html: string, images: Img[]): { text: string; images: Img[] } {
  const list = [...images];
  if (!html) return { text: "", images: list };
  const doc = new DOMParser().parseFromString(html, "text/html");
  const lines: string[] = [];
  const t = (el: Element) => (el.textContent || "").replace(/\s+/g, " ").trim();
  doc.body.childNodes.forEach((n) => {
    if (n.nodeType !== 1) return;
    const el = n as HTMLElement;
    const tag = el.tagName;
    if (tag === "H1") lines.push(`# ${t(el)}`);
    else if (tag === "H2") lines.push(`\n## ${t(el)}`);
    else if (tag === "H3") lines.push(`### ${t(el)}`);
    else if (tag === "UL") el.querySelectorAll(":scope > li").forEach((li) => lines.push(`- ${t(li)}`));
    else if (tag === "OL") {
      const st = Number(el.getAttribute("start")) || 1;
      el.querySelectorAll(":scope > li").forEach((li, i) => lines.push(`${st + i}. ${t(li)}`));
    } else if (tag === "TABLE") el.querySelectorAll("tr").forEach((tr) => lines.push(`| ${Array.from(tr.children).map(t).join(" | ")} |`));
    else if (tag === "FIGURE") {
      const img = el.querySelector("img");
      const key = img?.getAttribute("data-key") || "";
      if (!key) return;
      let k = list.findIndex((x) => x.key === key);
      if (k < 0) {
        list.push({ key, url: img?.getAttribute("src") || "" });
        k = list.length - 1;
      }
      lines.push(`[Ảnh ${k + 1}] ${t(el.querySelector("figcaption") || el)}`.trim());
    } else if (el.classList.contains("warn")) lines.push(`(Cảnh báo) ${t(el)}`);
    else if (t(el)) lines.push(t(el));
  });
  return { text: lines.join("\n").trim(), images: list };
}

const ManualCreatePage: React.FC = () => {
  const nav = useNavigate();
  const saved = useRef(loadSaved()).current;
  const [draftId] = useState(() => saved?.draftId || newId());
  const [messages, setMessages] = useState<Msg[]>(() => saved?.messages || []);
  const [images, setImages] = useState<Img[]>(() => (saved?.images || []).map((key) => ({ key, url: "" })));
  const [html, setHtml] = useState(saved?.html || "");
  const [version, setVersion] = useState(0); // đổi -> nạp lại bản soạn (AI vừa cập nhật)
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Img[]>([]); // ảnh đã chọn, chưa gửi
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"chat" | "doc">("chat"); // điện thoại
  const [quality, setQuality] = useState<"fast" | "deep">("fast");
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // mở lại nháp: link xem ảnh đã hết hạn -> xin link mới
  useEffect(() => {
    const keys = (saved?.images || []).filter(Boolean);
    if (!keys.length) return;
    api
      .post("/translate/manual-images", { keys })
      .then(({ data }) => setImages((l) => l.map((i) => ({ ...i, url: data.urls?.[i.key] || i.url }))))
      .catch(() => undefined);
    // chỉ chạy 1 lần
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // lưu nháp trên trình duyệt
  useEffect(() => {
    try {
      if (!messages.length && !html) localStorage.removeItem(STORE);
      else localStorage.setItem(STORE, JSON.stringify({ draftId, messages, images: images.map((i) => i.key), html } satisfies Saved));
    } catch {
      /* trình duyệt chặn lưu -> bỏ qua */
    }
  }, [draftId, messages, images, html]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  async function onFiles(files: FileList | null) {
    const list = Array.from(files || []).slice(0, 10);
    if (!list.length) return;
    setErr("");
    setUploading((n) => n + list.length);
    for (const f of list) {
      try {
        const { data, mediaType } = await imageToBase64(f, 1600);
        const r = await api.post("/translate/manual-image", { data: `data:${mediaType};base64,${data}`, docId: draftId }, { timeout: 2 * 60 * 1000 });
        setPending((p) => [...p, { key: r.data.key, url: r.data.url }]);
      } catch (e) {
        setErr(`Ảnh ${f.name}: ${errMsg(e)}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  async function send() {
    const body = text.trim();
    if ((!body && !pending.length) || busy || uploading) return;
    setErr("");
    // ảnh mới nối vào danh sách chung -> số [Ảnh k]
    const cur = htmlToText(html, images);
    const all = [...cur.images, ...pending];
    const nums = pending.map((_, i) => cur.images.length + i + 1);
    const userMsg: Msg = { role: "user", text: body, images: nums };
    const next = [...messages, userMsg];
    setMessages(next);
    setImages(all);
    setText("");
    setPending([]);
    setBusy(true);
    try {
      const { data } = await api.post(
        "/manual-files/chat",
        { messages: next, images: all.map((i) => i.key), current: cur.text, quality },
        { timeout: 5 * 60 * 1000 }
      );
      setMessages((m) => [...m, { role: "assistant", text: String(data?.reply || "Đã cập nhật."), images: [] }]);
      if (data?.manual) {
        setHtml(aiToHtml(data.manual as AiManual));
        setVersion((v) => v + 1);
      }
    } catch (e) {
      setErr(errMsg(e));
      // trả lại nội dung để gửi lại
      setMessages(messages);
      setText(body);
      setPending(pending);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    if (!window.confirm("Bỏ bản nháp này và bắt đầu lại từ đầu?")) return;
    try {
      localStorage.removeItem(STORE);
    } catch {
      /* bỏ qua */
    }
    window.location.reload();
  }

  const urlOf = (n: number) => images[n - 1]?.url || "";
  const ready = !!html;

  return (
    <div className="mx-auto max-w-7xl p-3 md:p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link to="/manual-files" className="text-sm text-sky-700 hover:underline">
          ← File HDSD
        </Link>
        <h1 className="text-lg font-semibold text-slate-800">Tạo HDSD cùng AI</h1>
        <div className="ml-auto flex items-center gap-2">
          <select
            value={quality}
            onChange={(e) => setQuality(e.target.value as "fast" | "deep")}
            className="h-9 rounded-lg border px-2 text-sm"
            title="Chế độ AI"
          >
            <option value="fast">AI nhanh</option>
            <option value="deep">AI kỹ (chậm hơn)</option>
          </select>
          {(messages.length > 0 || ready) && (
            <button onClick={reset} className="h-9 rounded-lg border px-3 text-sm text-slate-600 hover:bg-slate-50">
              Làm lại
            </button>
          )}
        </div>
      </div>

      {/* điện thoại: 2 tab */}
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 md:hidden">
        {(["chat", "doc"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`h-10 rounded-lg text-sm font-medium ${tab === t ? "bg-white shadow-sm" : "text-slate-600"}`}
          >
            {t === "chat" ? "💬 Trò chuyện" : `📄 Bản soạn${ready ? "" : " (trống)"}`}
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(320px,2fr)_3fr]">
        {/* ---------------- chat */}
        <div className={`${tab === "chat" ? "flex" : "hidden"} h-[calc(100dvh-190px)] flex-col rounded-2xl border bg-white md:sticky md:top-4 md:flex md:h-[calc(100vh-120px)]`}>
          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            <Bubble role="assistant" text={GREETING} />
            {messages.map((m, i) => (
              <Bubble key={i} role={m.role} text={m.text} imgs={m.images.map((n) => ({ n, url: urlOf(n) }))} />
            ))}
            {busy && <div className="text-sm text-slate-500">AI đang soạn… (có thể mất 20–60 giây)</div>}
            {ready && !busy && messages.length > 0 && messages[messages.length - 1].role === "assistant" && (
              <button onClick={() => setTab("doc")} className="text-sm text-indigo-700 underline md:hidden">
                Xem bản soạn →
              </button>
            )}
            <div ref={endRef} />
          </div>

          <div className="border-t p-2">
            {err && <div className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
            {(pending.length > 0 || uploading > 0) && (
              <div className="mb-2 flex flex-wrap gap-2">
                {pending.map((p, i) => (
                  <div key={p.key} className="relative">
                    <img src={p.url} alt="" className="h-16 w-16 rounded-lg border object-cover" />
                    <button
                      onClick={() => setPending((l) => l.filter((_, j) => j !== i))}
                      className="absolute -right-1.5 -top-1.5 h-6 w-6 rounded-full bg-slate-800 text-xs text-white"
                      aria-label="Bỏ ảnh"
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {uploading > 0 && <div className="flex h-16 items-center px-2 text-xs text-slate-500">Đang tải {uploading} ảnh…</div>}
              </div>
            )}
            <div className="flex items-end gap-2">
              <button
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                className="h-11 w-11 shrink-0 rounded-xl border text-lg active:bg-slate-100 disabled:opacity-50"
                title="Gửi ảnh (chụp hoặc chọn từ máy)"
              >
                📷
              </button>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !("ontouchstart" in window)) {
                    e.preventDefault();
                    send();
                  }
                }}
                rows={2}
                placeholder={messages.length ? "Bước tiếp theo / yêu cầu sửa…" : "vd: Máy hàn miệng túi FR-900. Bước 1: cắm điện, bật công tắc nguồn…"}
                className="min-h-11 flex-1 resize-none rounded-xl border px-3 py-2 text-[16px] focus:border-indigo-500 focus:outline-none"
              />
              <button
                onClick={send}
                disabled={busy || uploading > 0 || (!text.trim() && !pending.length)}
                className="h-11 shrink-0 rounded-xl bg-indigo-600 px-4 font-semibold text-white active:bg-indigo-700 disabled:opacity-50"
              >
                Gửi
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                onFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        </div>

        {/* ---------------- bản soạn */}
        <div className={`${tab === "doc" ? "block" : "hidden"} min-w-0 md:block`}>
          {ready ? (
            <ManualPanel
              key={version}
              docText=""
              quality={quality}
              initial={{ html }}
              onChange={(d) => setHtml(d?.html || "")}
              docId={draftId}
              hideRedraft
              publishLabel="💾 Lưu vào File HDSD"
              onPublished={() => {
                try {
                  localStorage.removeItem(STORE);
                } catch {
                  /* bỏ qua */
                }
                window.setTimeout(() => nav("/manual-files"), 800);
              }}
            />
          ) : (
            <div className="rounded-2xl border border-dashed bg-white p-6 text-sm text-slate-500">
              Bản HDSD sẽ hiện ở đây sau khi bạn kể các bước cho AI. Sau đó bạn sửa trực tiếp như Word, rồi bấm <b>Lưu vào File HDSD</b>.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const Bubble: React.FC<{ role: "user" | "assistant"; text: string; imgs?: { n: number; url: string }[] }> = ({ role, text, imgs }) => (
  <div className={`flex ${role === "user" ? "justify-end" : "justify-start"}`}>
    <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${role === "user" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-800"}`}>
      {text && <div className="whitespace-pre-wrap">{text}</div>}
      {!!imgs?.length && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {imgs.map((i) => (
            <div key={i.n} className="relative">
              {i.url ? <img src={i.url} alt="" className="h-20 w-20 rounded-lg object-cover" /> : <div className="h-20 w-20 rounded-lg bg-white/30" />}
              <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[10px] text-white">Ảnh {i.n}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  </div>
);

export default ManualCreatePage;