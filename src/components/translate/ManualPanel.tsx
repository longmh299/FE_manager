// src/components/translate/ManualPanel.tsx
// ✅ Tạo HƯỚNG DẪN VẬN HÀNH từ tài liệu vừa dịch.
// 1. Bấm "AI soạn hướng dẫn vận hành": AI đọc bản dịch -> an toàn, thông số, lắp đặt, các bước vận hành,
//    bảo dưỡng, lỗi thường gặp (chỉ lấy từ tài liệu, không bịa).
// 2. Sửa trực tiếp trên trang như Word: in đậm, tiêu đề mục, danh sách, khung cảnh báo, bảng.
// 3. Tải Word (có header công ty giống mẫu báo giá) hoặc Xuất PDF (mở hộp In -> "Lưu thành PDF").
// 4. Nháp được lưu kèm tài liệu trong Lịch sử (initial / onChange) — mở lại sửa tiếp được.
// 5. ẢNH MINH HOẠ: tài liệu chụp ảnh từng trang -> gửi kèm ảnh trang cho AI, BE cắt đúng hình minh hoạ
//    cho từng bước (lưu R2). Bấm vào ảnh để: chỉnh khung cắt, lấy cả trang, thay ảnh khác, xoá.
//    Ảnh trong khung soạn thảo: <figure data-page data-box><img data-key src><figcaption>.
import React, { useEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import api from "../../api/client";
import { imageToBase64 } from "../../utils/translateDoc";

/** Nháp lưu kèm tài liệu trong Lịch sử */
export type ManualDraft = { html: string; updatedAt?: string };
type UsageSummary = { cost: number; models: { model: string; calls: number; input: number; output: number; thinking: number; cost: number }[] };
export type AiBlock = {
  type: "p" | "ul" | "ol" | "warn" | "table" | "figure";
  text: string;
  items: string[];
  rows: string[][];
  start?: number;
  key?: string;
  url?: string;
  pageKey?: string;
  box?: number[];
};
export type AiManual = { title: string; subtitle: string; sections: { heading: string; blocks: AiBlock[] }[] };

// Nội dung gửi lên BE để tạo file Word (đọc từ khung soạn thảo)
type Run = { t: string; b?: boolean; i?: boolean };
type ExportBlock =
  | { type: "h1" | "h2" | "h3" | "p" | "warn" | "sub"; runs: Run[] }
  | { type: "ul" | "ol"; items: Run[][]; start?: number }
  | { type: "table"; rows: { head?: boolean; cells: Run[][] }[] }
  | { type: "img"; key: string; caption: string };

type Props = {
  docText: string;
  context?: string;
  quality: "fast" | "deep";
  onUsage?: (u: UsageSummary) => void;
  initial?: ManualDraft | null;
  onChange?: (d: ManualDraft | null) => void;
  /** id tài liệu trong Lịch sử (ảnh cắt ra lưu theo tài liệu, xoá tài liệu thì xoá ảnh) */
  docId?: string | null;
  /** Ảnh chụp từng trang (tài liệu dạng ảnh); tài liệu khác trả [] */
  getPageImages?: () => Promise<Blob[]>;
  /** loại tài liệu gốc — để báo khi không tự lấy được hình */
  docKind?: string | null;
  /** ✅ tài liệu Word: ảnh gốc đã lưu (theo thứ tự [Hình 1], [Hình 2]... trong bản dịch) */
  getDocFigures?: () => string[];
  /** ✅ trang Tạo HDSD (chat với AI): ẩn nút "AI soạn lại", đổi chữ nút lưu, báo ra ngoài khi lưu xong */
  hideRedraft?: boolean;
  publishLabel?: string;
  onPublished?: () => void;
};

function errMsg(e: unknown) {
  const err = e as { message?: string; response?: { data?: { message?: string } } };
  return err?.response?.data?.message || err?.message || "Có lỗi xảy ra";
}
async function blobErr(e: unknown) {
  const err = e as { response?: { data?: Blob } };
  if (err?.response?.data instanceof Blob) {
    try {
      return JSON.parse(await err.response.data.text())?.message || "Không tạo được file";
    } catch {
      /* bỏ qua */
    }
  }
  return errMsg(e);
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const sanitize = (html: string) =>
  DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      "h1", "h2", "h3", "p", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "div",
      "b", "strong", "i", "em", "br", "figure", "figcaption", "img",
    ],
    ALLOWED_ATTR: ["class", "start", "src", "alt", "data-key", "data-page", "data-box"],
  });

const figHtml = (f: { key: string; url: string; caption?: string; pageKey?: string; box?: number[] }) =>
  `<figure class="fig"${f.pageKey ? ` data-page="${esc(f.pageKey)}"` : ""}${
    f.box?.length === 4 ? ` data-box="${esc(f.box.map((v) => Number(v).toFixed(4)).join(","))}"` : ""
  }><img data-key="${esc(f.key)}" src="${esc(f.url)}" alt=""><figcaption>${esc(f.caption || "")}</figcaption></figure>`;

const WARN_RE = /^(cảnh báo|chú ý|nguy hiểm|lưu ý)\s*[:!-]/i;

/** Kết quả AI -> HTML cho khung soạn thảo */
// dùng lại ở trang Tạo HDSD (chat với AI)
// eslint-disable-next-line react-refresh/only-export-components
export function aiToHtml(m: AiManual) {
  const block = (b: AiBlock) => {
    if (b.type === "figure") return b.key && b.url ? figHtml({ key: b.key, url: b.url, caption: b.text, pageKey: b.pageKey, box: b.box }) : "";
    if (b.type === "ul" || b.type === "ol") {
      const st = b.type === "ol" && (b.start || 1) > 1 ? ` start="${Math.round(b.start!)}"` : "";
      return b.items.length ? `<${b.type}${st}>${b.items.map((i) => `<li>${esc(i)}</li>`).join("")}</${b.type}>` : "";
    }
    if (b.type === "table") {
      if (!b.rows.length) return "";
      return `<table><tbody>${b.rows
        .map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join("")}</tr>`)
        .join("")}</tbody></table>`;
    }
    if (b.type === "warn") return b.text ? `<div class="warn">${WARN_RE.test(b.text) ? "" : "<b>Cảnh báo:</b> "}${esc(b.text)}</div>` : "";
    return b.text ? `<p>${esc(b.text)}</p>` : "";
  };
  return (
    `<h1>${esc(m.title)}</h1>` +
    (m.subtitle ? `<p class="sub">${esc(m.subtitle)}</p>` : "") +
    m.sections.map((s) => (s.heading ? `<h2>${esc(s.heading)}</h2>` : "") + s.blocks.map(block).join("")).join("")
  );
}

/** Đọc khung soạn thảo -> các khối gửi BE */
function readRuns(node: Node, f: { b?: boolean; i?: boolean } = {}): Run[] {
  const out: Run[] = [];
  node.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n.textContent || "").replace(/\s+/g, " ");
      if (t) out.push({ t, ...(f.b ? { b: true } : {}), ...(f.i ? { i: true } : {}) });
    } else if (n.nodeType === Node.ELEMENT_NODE) {
      const tag = (n as Element).tagName;
      if (tag === "BR") out.push({ t: "\n" });
      else if (tag === "UL" || tag === "OL" || tag === "TABLE") return; // danh sách lồng: bỏ qua phần lồng
      else out.push(...readRuns(n, { b: f.b || tag === "B" || tag === "STRONG", i: f.i || tag === "I" || tag === "EM" }));
    }
  });
  // gộp các đoạn liền nhau cùng kiểu, bỏ khoảng trắng đầu/cuối
  const merged: Run[] = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && !!last.b === !!r.b && !!last.i === !!r.i) last.t += r.t;
    else merged.push({ ...r });
  }
  if (merged.length) {
    merged[0].t = merged[0].t.replace(/^\s+/, "");
    merged[merged.length - 1].t = merged[merged.length - 1].t.replace(/\s+$/, "");
  }
  return merged.filter((r) => r.t);
}

const BLOCK_TAGS = /^(P|DIV|H1|H2|H3|UL|OL|TABLE|FIGURE)$/;
function readBlocks(root: Element): ExportBlock[] {
  const out: ExportBlock[] = [];
  for (const el of Array.from(root.children)) {
    const tag = el.tagName;
    if (tag === "H1" || tag === "H2" || tag === "H3") out.push({ type: tag.toLowerCase() as "h1", runs: readRuns(el) });
    else if (tag === "FIGURE" || tag === "IMG") {
      const key = (tag === "IMG" ? (el as HTMLElement) : el.querySelector("img"))?.dataset.key;
      if (key) out.push({ type: "img", key, caption: (el.querySelector("figcaption")?.textContent || "").trim() });
    } else if (tag === "UL" || tag === "OL")
      out.push({
        type: tag === "UL" ? "ul" : "ol",
        ...(tag === "OL" ? { start: Number(el.getAttribute("start")) || 1 } : {}),
        items: Array.from(el.children).filter((li) => li.tagName === "LI").map((li) => readRuns(li)),
      });
    else if (tag === "TABLE")
      out.push({
        type: "table",
        rows: Array.from(el.querySelectorAll("tr")).map((tr) => ({
          head: Array.from(tr.children).every((c) => c.tagName === "TH"),
          cells: Array.from(tr.children).map((c) => readRuns(c)),
        })),
      });
    else if (el.classList.contains("warn")) out.push({ type: "warn", runs: readRuns(el) });
    else if (Array.from(el.children).some((c) => BLOCK_TAGS.test(c.tagName))) out.push(...readBlocks(el));
    else {
      const runs = readRuns(el);
      if (runs.length) out.push({ type: el.classList.contains("sub") ? "sub" : "p", runs });
    }
  }
  return out.filter((b) => !("runs" in b) || b.runs.length);
}

const editorCls = [
  "min-h-[50vh] outline-none text-[16px] leading-relaxed text-slate-900",
  "[&_h1]:mb-1 [&_h1]:text-center [&_h1]:text-xl [&_h1]:font-bold",
  "[&_.sub]:mb-4 [&_.sub]:text-center [&_.sub]:text-slate-500",
  "[&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:border-b-2 [&_h2]:border-sky-800 [&_h2]:pb-1 [&_h2]:text-[17px] [&_h2]:font-bold [&_h2]:text-sky-900",
  "[&_h3]:mb-1 [&_h3]:mt-3 [&_h3]:font-semibold",
  "[&_p]:mb-2 [&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-6",
  "[&_table]:mb-3 [&_table]:w-full [&_table]:border-collapse [&_table]:text-[15px]",
  "[&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1 [&_td]:align-top",
  "[&_th]:border [&_th]:border-slate-300 [&_th]:bg-sky-50 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left",
  "[&_.warn]:mb-3 [&_.warn]:rounded [&_.warn]:border [&_.warn]:border-l-8 [&_.warn]:border-red-600 [&_.warn]:bg-red-50 [&_.warn]:px-3 [&_.warn]:py-2",
  "[&_figure]:mx-auto [&_figure]:mb-3 [&_figure]:mt-1 [&_figure]:max-w-md [&_figure]:cursor-pointer [&_figure]:rounded-lg [&_figure]:p-1",
  "[&_figure.sel]:outline [&_figure.sel]:outline-4 [&_figure.sel]:outline-indigo-400",
  "[&_figure_img]:mx-auto [&_figure_img]:max-h-80 [&_figure_img]:rounded [&_figure_img]:border [&_figure_img]:bg-slate-100",
  "[&_figcaption]:mt-1 [&_figcaption]:cursor-text [&_figcaption]:text-center [&_figcaption]:text-sm [&_figcaption]:italic [&_figcaption]:text-slate-500",
].join(" ");

/** Chuẩn bị ảnh trong khung soạn thảo: ảnh không gõ chữ vào được, chú thích thì sửa được */
function prepFigures(root: HTMLElement) {
  root.querySelectorAll("figure").forEach((f) => {
    f.setAttribute("contenteditable", "false");
    f.querySelector("figcaption")?.setAttribute("contenteditable", "true");
  });
}
/** HTML để lưu: bỏ dấu đang chọn / thuộc tính sửa tạm */
function serialize(root: HTMLElement) {
  const c = root.cloneNode(true) as HTMLElement;
  c.querySelectorAll(".sel").forEach((e) => e.classList.remove("sel"));
  c.querySelectorAll("[contenteditable]").forEach((e) => e.removeAttribute("contenteditable"));
  return c.innerHTML;
}
const fileToB64 = (f: Blob) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => bad(new Error("Không đọc được ảnh"));
    r.readAsDataURL(f);
  });

// ---------------------------------------------------------------- khung chỉnh vùng cắt ảnh
type Box = [number, number, number, number];
const CropModal: React.FC<{ src: string; box: Box; busy: boolean; onCancel: () => void; onSave: (b: Box) => void }> = ({
  src,
  box: initBox,
  busy,
  onCancel,
  onSave,
}) => {
  const [box, setBox] = useState<Box>(initBox);
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: string; x: number; y: number; b: Box } | null>(null);
  const cl = (v: number) => Math.min(1, Math.max(0, v));

  function down(mode: string) {
    return (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      drag.current = { mode, x: e.clientX, y: e.clientY, b: box };
    };
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    const r = wrap.current?.getBoundingClientRect();
    if (!d || !r) return;
    const dx = (e.clientX - d.x) / r.width;
    const dy = (e.clientY - d.y) / r.height;
    let [x0, y0, x1, y1] = d.b;
    const MIN = 0.04;
    if (d.mode === "move") {
      const w = x1 - x0;
      const h = y1 - y0;
      x0 = cl(Math.min(x0 + dx, 1 - w));
      y0 = cl(Math.min(y0 + dy, 1 - h));
      x1 = x0 + w;
      y1 = y0 + h;
    } else {
      if (d.mode.includes("w")) x0 = cl(Math.min(x0 + dx, x1 - MIN));
      if (d.mode.includes("e")) x1 = cl(Math.max(x1 + dx, x0 + MIN));
      if (d.mode.includes("n")) y0 = cl(Math.min(y0 + dy, y1 - MIN));
      if (d.mode.includes("s")) y1 = cl(Math.max(y1 + dy, y0 + MIN));
    }
    setBox([x0, y0, x1, y1]);
  }
  const up = () => (drag.current = null);
  const pct = (v: number) => `${v * 100}%`;
  const handle = (mode: string, pos: React.CSSProperties) => (
    <div
      onPointerDown={down(mode)}
      style={{ ...pos, touchAction: "none" }}
      className="absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white bg-indigo-600 shadow"
    />
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/80" role="dialog" aria-label="Chỉnh khung ảnh">
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <span className="text-sm">Kéo khung hoặc 4 góc cho vừa hình</span>
        <button onClick={() => setBox([0, 0, 1, 1])} className="rounded-lg border border-white/40 px-3 py-1.5 text-sm">
          Cả trang
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-3">
        <div ref={wrap} className="relative inline-block select-none" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <img src={src} alt="" draggable={false} className="block max-h-[70vh] max-w-full" />
          {/* phần ngoài khung tối đi */}
          <div className="pointer-events-none absolute inset-0" style={{ boxShadow: "inset 0 0 0 9999px rgba(0,0,0,.45)", clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${pct(box[0])} ${pct(box[1])},${pct(box[0])} ${pct(box[3])},${pct(box[2])} ${pct(box[3])},${pct(box[2])} ${pct(box[1])},${pct(box[0])} ${pct(box[1])})` }} />
          <div
            onPointerDown={down("move")}
            style={{ left: pct(box[0]), top: pct(box[1]), width: pct(box[2] - box[0]), height: pct(box[3] - box[1]), touchAction: "none" }}
            className="absolute cursor-move border-2 border-white"
          />
          {handle("nw", { left: pct(box[0]), top: pct(box[1]) })}
          {handle("ne", { left: pct(box[2]), top: pct(box[1]) })}
          {handle("sw", { left: pct(box[0]), top: pct(box[3]) })}
          {handle("se", { left: pct(box[2]), top: pct(box[3]) })}
        </div>
      </div>
      <div className="flex gap-2 px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-2">
        <button onClick={onCancel} disabled={busy} className="h-12 flex-1 rounded-xl bg-white/90 font-medium">
          Huỷ
        </button>
        <button onClick={() => onSave(box)} disabled={busy} className="h-12 flex-1 rounded-xl bg-indigo-600 font-semibold text-white disabled:opacity-60">
          {busy ? "Đang cắt…" : "Lưu khung"}
        </button>
      </div>
    </div>
  );
};

const ToolBtn: React.FC<{ onClick: () => void; title: string; children: React.ReactNode }> = ({ onClick, title, children }) => (
  <button
    type="button"
    title={title}
    onMouseDown={(e) => e.preventDefault()} // giữ con trỏ trong khung soạn thảo
    onClick={onClick}
    className="h-10 min-w-10 shrink-0 rounded-lg border bg-white px-2.5 text-sm active:bg-slate-100"
  >
    {children}
  </button>
);

const ManualPanel: React.FC<Props> = ({
  docText, context, quality, onUsage, initial, onChange, docId, getPageImages, docKind, getDocFigures, hideRedraft, publishLabel, onPublished,
}) => {
  const [html, setHtml] = useState<string>(() => (initial?.html ? sanitize(initial.html) : ""));
  const [busy, setBusy] = useState<"" | "draft" | "docx" | "pdf" | "img" | "publish">("");
  // ✅ đưa sang trang File HDSD
  const [pub, setPub] = useState<{ title: string; machineCode: string; existing: { title: string; updatedAt: string } | null } | null>(null);
  const [progress, setProgress] = useState("");
  const [selFig, setSelFig] = useState<HTMLElement | null>(null);
  const [crop, setCrop] = useState<{ fig: HTMLElement; src: string; box: Box } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileMode = useRef<"insert" | "replace">("insert");
  const savedRange = useRef<Range | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const ed = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Đưa HTML vào khung soạn thảo khi mới có (AI soạn xong / mở lại) — khi đang gõ thì KHÔNG ghi đè
  const loadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (ed.current && html && loadedRef.current !== html) {
      ed.current.innerHTML = html;
      loadedRef.current = html;
      prepFigures(ed.current);
    }
  }, [html]);

  // Mở lại từ Lịch sử: link xem ảnh đã hết hạn -> xin link mới
  useEffect(() => {
    const root = ed.current;
    if (!root || !initial?.html) return;
    const imgs = Array.from(root.querySelectorAll<HTMLImageElement>("img[data-key]"));
    if (!imgs.length) return;
    api
      .post("/translate/manual-images", { keys: imgs.map((i) => i.dataset.key) })
      .then(({ data }) => imgs.forEach((i) => data.urls?.[i.dataset.key!] && (i.src = data.urls[i.dataset.key!])))
      .catch(() => setMsg({ type: "err", text: "Không tải được ảnh minh hoạ, thử mở lại tài liệu." }));
    // chỉ chạy 1 lần khi mở
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Gõ xong ~1 giây -> báo ra ngoài để lưu vào Lịch sử
  const timer = useRef<number | undefined>(undefined);
  function onInput() {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const h = ed.current ? serialize(ed.current) : "";
      loadedRef.current = h;
      setHtml(h);
      onChangeRef.current?.(h ? { html: h, updatedAt: new Date().toISOString() } : null);
    }, 1000);
  }
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function makeDraft() {
    if (html && !window.confirm("AI sẽ soạn lại từ đầu, các chỗ bạn đã sửa sẽ mất. Tiếp tục?")) return;
    setBusy("draft");
    setMsg(null);
    setSelFig(null);
    try {
      // ảnh chụp từng trang -> gửi kèm để AI chọn hình minh hoạ
      const images: { data: string; mediaType: string }[] = [];
      let blobs: Blob[] = [];
      try {
        setProgress("Đang lấy ảnh các trang…");
        blobs = (await getPageImages?.()) || [];
      } catch {
        blobs = [];
      }
      const maxSide = blobs.length > 20 ? 1400 : 1800; // nhiều trang thì gửi nhẹ hơn
      for (const [i, b] of blobs.slice(0, 40).entries()) {
        setProgress(`Đang chuẩn bị ảnh trang ${i + 1}/${Math.min(blobs.length, 40)}…`);
        try {
          images.push(await imageToBase64(b as File, maxSide));
        } catch {
          /* ảnh lỗi -> bỏ qua */
        }
      }
      // tài liệu Word: dùng luôn ảnh gốc đã lưu khi dịch
      const figures = images.length ? [] : (getDocFigures?.() || []).slice(0, 40);
      setProgress(
        images.length
          ? `AI đang đọc ${images.length} trang và soạn… (1–3 phút)`
          : figures.length
          ? `AI đang xem ${figures.length} hình và soạn… (1–3 phút)`
          : "AI đang soạn… (khoảng 1 phút)"
      );
      const r = await api.post(
        "/translate/manual-draft",
        { doc: docText, context, quality, images, figures: figures.length ? figures : undefined, docId: docId || undefined },
        { timeout: 8 * 60 * 1000 }
      );
      onUsage?.(r.data.usage);
      const h = sanitize(aiToHtml(r.data.manual));
      setHtml(h);
      onChangeRef.current?.({ html: h, updatedAt: new Date().toISOString() });
      const n = r.data.figures || 0;
      setMsg({
        type: "ok",
        text:
          (images.length || figures.length
            ? n
              ? `AI đã soạn xong, kèm ${n} ảnh minh hoạ. Bấm vào ảnh để chỉnh khung / thay / xoá.`
              : "AI đã soạn xong nhưng không thấy hình minh hoạ phù hợp trong ảnh trang."
            : "AI đã soạn xong. Chạm vào nội dung để sửa trực tiếp.") + (r.data.figFailed ? ` (${r.data.figFailed} ảnh cắt lỗi, đã bỏ qua)` : ""),
      });
    } catch (e) {
      setMsg({ type: "err", text: errMsg(e) });
    } finally {
      setBusy("");
      setProgress("");
    }
  }

  // ---------------- công cụ định dạng
  function exec(cmd: string, val?: string) {
    ed.current?.focus();
    document.execCommand(cmd, false, val);
    onInput();
  }
  function cellAtCaret() {
    const n = window.getSelection()?.anchorNode;
    const el = n ? (n.nodeType === 1 ? (n as Element) : n.parentElement) : null;
    return el && ed.current?.contains(el) ? el.closest("td,th") : null;
  }
  function insertTable() {
    exec(
      "insertHTML",
      "<table><tbody><tr><th>Cột 1</th><th>Cột 2</th></tr><tr><td>…</td><td>…</td></tr><tr><td>…</td><td>…</td></tr></tbody></table><p><br></p>"
    );
  }
  function addRow() {
    const tr = cellAtCaret()?.closest("tr");
    if (!tr) return setMsg({ type: "err", text: "Đặt con trỏ vào một ô của bảng trước" });
    const row = document.createElement("tr");
    for (let i = 0; i < tr.children.length; i++) {
      const td = document.createElement("td");
      td.innerHTML = "<br>";
      row.appendChild(td);
    }
    tr.after(row);
    onInput();
  }
  function delRow() {
    const tr = cellAtCaret()?.closest("tr");
    if (!tr) return setMsg({ type: "err", text: "Đặt con trỏ vào dòng cần xoá trước" });
    const table = tr.closest("table");
    tr.remove();
    if (table && !table.querySelector("tr")) table.remove();
    onInput();
  }

  // ---------------- ảnh minh hoạ
  function onEditorClick(e: React.MouseEvent) {
    const t = e.target as HTMLElement;
    const fig = t.closest("figure") as HTMLElement | null;
    if (fig && t.tagName !== "FIGCAPTION" && ed.current?.contains(fig)) {
      ed.current.querySelectorAll("figure.sel").forEach((f) => f.classList.remove("sel"));
      fig.classList.add("sel");
      setSelFig(fig);
    } else if (selFig) {
      selFig.classList.remove("sel");
      setSelFig(null);
    }
  }
  function closeFig() {
    selFig?.classList.remove("sel");
    setSelFig(null);
  }
  function setFigImage(fig: HTMLElement, key: string, url: string, box?: number[]) {
    const img = fig.querySelector("img");
    if (img) {
      img.dataset.key = key;
      img.src = url;
    }
    if (box) fig.dataset.box = box.map((v) => v.toFixed(4)).join(",");
    onInput();
  }
  async function openCrop() {
    const fig = selFig;
    const pageKey = fig?.dataset.page;
    if (!fig || !pageKey) return;
    setBusy("img");
    try {
      const { data } = await api.post("/translate/manual-images", { keys: [pageKey] });
      const b = (fig.dataset.box || "0,0,1,1").split(",").map(Number);
      setCrop({ fig, src: data.urls[pageKey], box: (b.length === 4 && b.every(Number.isFinite) ? b : [0, 0, 1, 1]) as Box });
    } catch (e) {
      setMsg({ type: "err", text: errMsg(e) });
    } finally {
      setBusy("");
    }
  }
  async function saveCrop(box: Box, fig = crop?.fig) {
    const pageKey = fig?.dataset.page;
    if (!fig || !pageKey) return;
    setBusy("img");
    try {
      const { data } = await api.post("/translate/manual-recrop", { pageKey, box });
      setFigImage(fig, data.key, data.url, box);
      setCrop(null);
    } catch (e) {
      setMsg({ type: "err", text: errMsg(e) });
    } finally {
      setBusy("");
    }
  }
  function removeFig() {
    selFig?.remove();
    setSelFig(null);
    onInput();
  }
  function pickImage(mode: "insert" | "replace") {
    fileMode.current = mode;
    const sel = window.getSelection();
    savedRange.current = sel && sel.rangeCount && ed.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    fileRef.current?.click();
  }
  async function onFile(f: File | undefined) {
    if (!f) return;
    setBusy("img");
    setMsg(null);
    try {
      const { data } = await api.post("/translate/manual-image", { data: await fileToB64(f), docId: docId || undefined }, { timeout: 2 * 60 * 1000 });
      if (fileMode.current === "replace" && selFig) {
        delete selFig.dataset.page; // ảnh tự chọn: không còn ảnh trang để chỉnh khung
        delete selFig.dataset.box;
        setFigImage(selFig, data.key, data.url);
      } else {
        const root = ed.current!;
        root.focus();
        const sel = window.getSelection();
        if (savedRange.current && sel) {
          sel.removeAllRanges();
          sel.addRange(savedRange.current);
        }
        const html = figHtml({ key: data.key, url: data.url, caption: "" }) + "<p><br></p>";
        if (savedRange.current) document.execCommand("insertHTML", false, html);
        else root.insertAdjacentHTML("beforeend", html);
        prepFigures(root);
        onInput();
      }
    } catch (e) {
      setMsg({ type: "err", text: errMsg(e) });
    } finally {
      setBusy("");
    }
  }

  // ---------------- xuất file
  async function fetchDocx() {
    const root = ed.current;
    if (!root) throw new Error("Chưa có nội dung");
    const blocks = readBlocks(root);
    if (!blocks.length) throw new Error("Hướng dẫn đang trống");
    const title = root.querySelector("h1")?.textContent?.trim() || "Hướng dẫn vận hành";
    const r = await api.post("/translate/manual-docx", { title, blocks }, { responseType: "blob", timeout: 2 * 60 * 1000 });
    const cd = String(r.headers["content-disposition"] || "");
    const name = decodeURIComponent(cd.match(/filename\*=UTF-8''([^;]+)/)?.[1] || "Huong_dan_van_hanh.docx");
    return { blob: r.data as Blob, name, title };
  }

  /** Mở hộp "Tải lên HDSD": tên mặc định = tiêu đề hướng dẫn; tài liệu này đã tải lên trước thì báo sẽ thay bản cũ */
  async function openPublish() {
    const root = ed.current;
    if (!root || !readBlocks(root).length) return setMsg({ type: "err", text: "Hướng dẫn đang trống" });
    const title = root.querySelector("h1")?.textContent?.trim() || "Hướng dẫn vận hành";
    let existing: { title: string; updatedAt: string } | null = null;
    if (docId) {
      try {
        const { data } = await api.get("/manual-files", { params: { sourceDocId: docId } });
        const it = data?.items?.[0];
        if (it) existing = { title: String(it.title || ""), updatedAt: String(it.updatedAt || "") };
      } catch {
        /* không kiểm tra được thì vẫn cho tải lên */
      }
    }
    setPub({ title: existing?.title || title, machineCode: "", existing });
  }
  async function doPublish() {
    if (!pub || !ed.current) return;
    if (!pub.title.trim()) return setMsg({ type: "err", text: "Nhập tên hướng dẫn." });
    setBusy("publish");
    setMsg(null);
    try {
      const { data } = await api.post(
        "/manual-files/from-manual",
        { title: pub.title.trim(), machineCode: pub.machineCode.trim() || undefined, blocks: readBlocks(ed.current), sourceDocId: docId || undefined },
        { timeout: 2 * 60 * 1000 }
      );
      setPub(null);
      onPublished?.();
      setMsg({
        type: "ok",
        text: data?.replaced ? "Đã cập nhật bản mới vào trang File HDSD." : "Đã tải lên trang File HDSD. Mọi người vào Tài liệu → File HDSD để xem, tải về.",
      });
    } catch (e) {
      setMsg({ type: "err", text: errMsg(e) });
    } finally {
      setBusy("");
    }
  }

  async function downloadDocx() {
    setBusy("docx");
    setMsg(null);
    try {
      const f = await fetchDocx();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(f.blob);
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setMsg({ type: "ok", text: `Đã tải ${f.name}` });
    } catch (e) {
      setMsg({ type: "err", text: await blobErr(e) });
    } finally {
      setBusy("");
    }
  }

  /** PDF: vẽ đúng file Word (có header công ty) vào khung ẩn rồi mở hộp In -> chọn "Lưu thành PDF" */
  async function exportPdf() {
    setBusy("pdf");
    setMsg(null);
    let frame: HTMLIFrameElement | null = null;
    try {
      const f = await fetchDocx();
      const { renderAsync } = await import("docx-preview");
      frame = document.createElement("iframe");
      frame.setAttribute("aria-hidden", "true");
      Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
      document.body.appendChild(frame);
      const d = frame.contentDocument!;
      d.open();
      d.write(
        `<!doctype html><html><head><meta charset="utf-8"><title>${esc(f.name.replace(/\.docx$/, ""))}</title><style>
@page{size:A4;margin:0}
html,body{margin:0;background:#fff}
.docx-wrapper{background:#fff!important;padding:0!important;display:block!important}
.docx-wrapper>section.docx{box-shadow:none!important;margin:0 auto!important;break-after:page}
td{writing-mode:horizontal-tb!important;transform:none!important}
</style></head><body><div id="c"></div></body></html>`
      );
      d.close();
      await renderAsync(f.blob, d.getElementById("c")!, d.head, { inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true });
      // chờ logo / ảnh vẽ xong
      await Promise.all(
        Array.from(d.images).map((img) => (img.complete ? null : new Promise((ok) => ((img.onload = ok), (img.onerror = ok)))))
      );
      const w = frame.contentWindow!;
      const fr = frame;
      w.addEventListener("afterprint", () => setTimeout(() => fr.remove(), 500));
      setTimeout(() => fr.isConnected && fr.remove(), 10 * 60 * 1000);
      w.focus();
      w.print();
      setMsg({ type: "ok", text: 'Trong hộp In, chọn máy in "Lưu thành PDF" (Save as PDF).' });
    } catch (e) {
      frame?.remove();
      setMsg({ type: "err", text: await blobErr(e) });
    } finally {
      setBusy("");
    }
  }

  // ------------------------------------------------------------ chưa soạn
  if (!html) {
    return (
      <div className="space-y-3 pb-4">
        <div className="rounded-2xl border bg-white p-4">
          <div className="text-base font-semibold text-slate-800">Hướng dẫn vận hành</div>
          <p className="mt-1 text-sm text-slate-600">
            AI đọc bản dịch và soạn hướng dẫn gọn gồm: an toàn, thông số chính, lắp đặt, các bước vận hành, bảo dưỡng, lỗi thường gặp. Bạn sửa
            lại tuỳ ý rồi tải Word hoặc PDF (có header công ty).
          </p>
          <p className="mt-2 text-sm text-slate-500">
            {docKind === "images"
              ? "📷 Tài liệu chụp ảnh: AI tự cắt hình minh hoạ từ ảnh trang, chèn dưới từng bước."
              : docKind === "docx"
              ? "📘 Tài liệu Word: AI dùng hình gốc trong file, chèn dưới từng bước."
              : "Tài liệu PDF / Excel: chưa tự lấy hình — soạn xong dùng nút 🖼 Ảnh để chèn ảnh."}
          </p>
          <button
            onClick={makeDraft}
            disabled={!!busy || !docText.trim()}
            className="mt-3 h-12 w-full rounded-xl bg-indigo-600 text-[15px] font-semibold text-white active:bg-indigo-700 disabled:opacity-50"
          >
            {busy === "draft" ? progress || "AI đang soạn…" : "✨ AI soạn hướng dẫn vận hành"}
          </button>
        </div>
        {msg && <div className={`rounded-xl px-3 py-2 text-sm ${msg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</div>}
      </div>
    );
  }

  // ------------------------------------------------------------ đang sửa
  return (
    <div className="space-y-3 pb-40 md:pb-4">
      {/* thanh công cụ dính trên khi cuộn (dưới thanh tab) */}
      <div className="sticky top-12 z-10 -mx-3 flex gap-1.5 overflow-x-auto border-b bg-slate-50 px-3 py-2 md:mx-0 md:rounded-xl md:border">
        <ToolBtn title="In đậm" onClick={() => exec("bold")}>
          <b>B</b>
        </ToolBtn>
        <ToolBtn title="In nghiêng" onClick={() => exec("italic")}>
          <i>I</i>
        </ToolBtn>
        <ToolBtn title="Tiêu đề mục" onClick={() => exec("formatBlock", "h2")}>
          Mục
        </ToolBtn>
        <ToolBtn title="Tiêu đề nhỏ" onClick={() => exec("formatBlock", "h3")}>
          Mục nhỏ
        </ToolBtn>
        <ToolBtn title="Đoạn thường" onClick={() => exec("formatBlock", "p")}>
          Đoạn
        </ToolBtn>
        <ToolBtn title="Danh sách chấm" onClick={() => exec("insertUnorderedList")}>
          • Ds
        </ToolBtn>
        <ToolBtn title="Danh sách số" onClick={() => exec("insertOrderedList")}>
          1. Ds
        </ToolBtn>
        <ToolBtn title="Khung cảnh báo" onClick={() => exec("insertHTML", '<div class="warn"><b>Cảnh báo:</b> …</div><p><br></p>')}>
          ⚠ Cảnh báo
        </ToolBtn>
        <ToolBtn title="Chèn bảng" onClick={insertTable}>
          ▦ Bảng
        </ToolBtn>
        <ToolBtn title="Chèn ảnh (chụp hoặc chọn từ máy)" onClick={() => pickImage("insert")}>
          🖼 Ảnh
        </ToolBtn>
        <ToolBtn title="Thêm dòng bảng (dưới dòng đang chọn)" onClick={addRow}>
          + Dòng
        </ToolBtn>
        <ToolBtn title="Xoá dòng bảng đang chọn" onClick={delRow}>
          − Dòng
        </ToolBtn>
        <ToolBtn title="Hoàn tác" onClick={() => exec("undo")}>
          ↶
        </ToolBtn>
        <ToolBtn title="Làm lại" onClick={() => exec("redo")}>
          ↷
        </ToolBtn>
      </div>

      <div className="rounded-2xl border bg-white p-4 shadow-sm md:p-8">
        <div
          ref={ed}
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          onInput={onInput}
          onClick={onEditorClick}
          onFocus={() => document.execCommand("defaultParagraphSeparator", false, "p")}
          onPaste={(e) => {
            // dán: chỉ lấy chữ thuần để không kéo theo định dạng lạ từ web / Word
            e.preventDefault();
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
          className={editorCls}
        />
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {!hideRedraft && (
        <button onClick={makeDraft} disabled={!!busy} className="w-full text-center text-sm text-slate-500 underline disabled:opacity-50">
          {busy === "draft" ? progress || "AI đang soạn lại…" : "↻ Cho AI soạn lại từ đầu"}
        </button>
      )}

      {crop && <CropModal src={crop.src} box={crop.box} busy={busy === "img"} onCancel={() => setCrop(null)} onSave={(b) => saveCrop(b)} />}

      {msg && <div className={`rounded-xl px-3 py-2 text-sm ${msg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</div>}

      {/* nút dính đáy màn hình trên điện thoại */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-white px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 md:static md:border-0 md:p-0">
        {selFig && (
          <div className="mx-auto mb-2 flex max-w-3xl flex-wrap gap-1.5 rounded-xl bg-indigo-50 p-2">
            <span className="w-full px-1 text-xs font-medium text-indigo-900">{busy === "img" ? "Đang xử lý ảnh…" : "Ảnh đang chọn:"}</span>
            {selFig.dataset.page && (
              <>
                <button disabled={!!busy} onClick={openCrop} className="h-10 rounded-lg bg-white px-3 text-sm disabled:opacity-50">
                  ✂ Chỉnh khung
                </button>
                <button disabled={!!busy} onClick={() => saveCrop([0, 0, 1, 1], selFig)} className="h-10 rounded-lg bg-white px-3 text-sm disabled:opacity-50">
                  ▭ Cả trang
                </button>
              </>
            )}
            <button disabled={!!busy} onClick={() => pickImage("replace")} className="h-10 rounded-lg bg-white px-3 text-sm disabled:opacity-50">
              🔁 Thay ảnh
            </button>
            <button disabled={!!busy} onClick={removeFig} className="h-10 rounded-lg bg-white px-3 text-sm text-red-600 disabled:opacity-50">
              🗑 Xoá
            </button>
            <button onClick={closeFig} className="ml-auto h-10 rounded-lg px-3 text-sm text-slate-500">
              Xong
            </button>
          </div>
        )}
        <div className="mx-auto flex max-w-3xl gap-2">
          <button
            onClick={downloadDocx}
            disabled={!!busy}
            className="h-12 flex-1 rounded-xl border text-[15px] font-medium active:bg-slate-100 disabled:opacity-50"
          >
            {busy === "docx" ? "Đang tạo…" : "⬇ Tải Word"}
          </button>
          <button
            onClick={exportPdf}
            disabled={!!busy}
            className="h-12 flex-1 rounded-xl bg-indigo-600 text-[15px] font-semibold text-white active:bg-indigo-700 disabled:opacity-50"
          >
            {busy === "pdf" ? "Đang chuẩn bị…" : "🖨 Xuất PDF"}
          </button>
        </div>
        <div className="mx-auto mt-2 flex max-w-3xl">
          <button
            onClick={openPublish}
            disabled={!!busy}
            className="h-11 flex-1 rounded-xl border border-emerald-300 bg-emerald-50 text-[15px] font-semibold text-emerald-800 active:bg-emerald-100 disabled:opacity-50"
          >
            {busy === "publish" ? "Đang lưu…" : publishLabel || "📤 Tải lên HDSD"}
          </button>
        </div>
      </div>

      {/* ✅ hộp tải lên trang File HDSD */}
      {pub && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={() => busy !== "publish" && setPub(null)}>
          <div className="w-full max-w-md space-y-3 rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Tải lên HDSD">
            <div className="text-base font-semibold text-slate-800">Tải lên trang File HDSD</div>
            <p className="text-sm text-slate-500">Tạo file Word theo mẫu công ty từ nội dung đang sửa, đưa vào Tài liệu → File HDSD. Mọi người đều xem và tải về được.</p>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Tên hướng dẫn</span>
              <input
                className="h-11 w-full rounded-lg border px-3 text-[16px]"
                value={pub.title}
                onChange={(e) => setPub({ ...pub, title: e.target.value })}
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Mã máy (không bắt buộc)</span>
              <input
                className="h-11 w-full rounded-lg border px-3 text-[16px]"
                placeholder="vd DZ-400"
                value={pub.machineCode}
                onChange={(e) => setPub({ ...pub, machineCode: e.target.value })}
              />
            </label>
            {pub.existing && (
              <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Tài liệu này đã tải lên trước đó ({pub.existing.title}
                {pub.existing.updatedAt ? `, ${new Date(pub.existing.updatedAt).toLocaleDateString("vi-VN")}` : ""}). Tải lên lần này sẽ <b>thay bản cũ</b>.
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <button onClick={() => setPub(null)} disabled={busy === "publish"} className="h-11 flex-1 rounded-xl border font-medium">
                Huỷ
              </button>
              <button
                onClick={doPublish}
                disabled={busy === "publish"}
                className="h-11 flex-1 rounded-xl bg-emerald-600 font-semibold text-white disabled:opacity-60"
              >
                {busy === "publish" ? "Đang tải lên…" : pub.existing ? "Thay bản cũ" : "Tải lên"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ManualPanel;