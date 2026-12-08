// src/components/translate/ManualPanel.tsx
// ✅ Tạo HƯỚNG DẪN VẬN HÀNH từ tài liệu vừa dịch.
// 1. Bấm "AI soạn hướng dẫn vận hành": AI đọc bản dịch -> an toàn, thông số, lắp đặt, các bước vận hành,
//    bảo dưỡng, lỗi thường gặp (chỉ lấy từ tài liệu, không bịa).
// 2. Sửa trực tiếp trên trang như Word: in đậm, tiêu đề mục, danh sách, khung cảnh báo, bảng.
// 3. Tải Word (có header công ty giống mẫu báo giá) hoặc Xuất PDF (mở hộp In -> "Lưu thành PDF").
// 4. Nháp được lưu kèm tài liệu trong Lịch sử (initial / onChange) — mở lại sửa tiếp được.
import React, { useEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import api from "../../api/client";

/** Nháp lưu kèm tài liệu trong Lịch sử */
export type ManualDraft = { html: string; updatedAt?: string };
type UsageSummary = { cost: number; models: { model: string; calls: number; input: number; output: number; thinking: number; cost: number }[] };
type AiBlock = { type: "p" | "ul" | "ol" | "warn" | "table"; text: string; items: string[]; rows: string[][] };
type AiManual = { title: string; subtitle: string; sections: { heading: string; blocks: AiBlock[] }[] };

// Nội dung gửi lên BE để tạo file Word (đọc từ khung soạn thảo)
type Run = { t: string; b?: boolean; i?: boolean };
type ExportBlock =
  | { type: "h1" | "h2" | "h3" | "p" | "warn" | "sub"; runs: Run[] }
  | { type: "ul" | "ol"; items: Run[][] }
  | { type: "table"; rows: { head?: boolean; cells: Run[][] }[] };

type Props = {
  docText: string;
  context?: string;
  quality: "fast" | "deep";
  onUsage?: (u: UsageSummary) => void;
  initial?: ManualDraft | null;
  onChange?: (d: ManualDraft | null) => void;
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
    ALLOWED_TAGS: ["h1", "h2", "h3", "p", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "div", "b", "strong", "i", "em", "br"],
    ALLOWED_ATTR: ["class"],
  });

const WARN_RE = /^(cảnh báo|chú ý|nguy hiểm|lưu ý)\s*[:!-]/i;

/** Kết quả AI -> HTML cho khung soạn thảo */
function aiToHtml(m: AiManual) {
  const block = (b: AiBlock) => {
    if (b.type === "ul" || b.type === "ol") return b.items.length ? `<${b.type}>${b.items.map((i) => `<li>${esc(i)}</li>`).join("")}</${b.type}>` : "";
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

const BLOCK_TAGS = /^(P|DIV|H1|H2|H3|UL|OL|TABLE)$/;
function readBlocks(root: Element): ExportBlock[] {
  const out: ExportBlock[] = [];
  for (const el of Array.from(root.children)) {
    const tag = el.tagName;
    if (tag === "H1" || tag === "H2" || tag === "H3") out.push({ type: tag.toLowerCase() as "h1", runs: readRuns(el) });
    else if (tag === "UL" || tag === "OL")
      out.push({ type: tag === "UL" ? "ul" : "ol", items: Array.from(el.children).filter((li) => li.tagName === "LI").map((li) => readRuns(li)) });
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
].join(" ");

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

const ManualPanel: React.FC<Props> = ({ docText, context, quality, onUsage, initial, onChange }) => {
  const [html, setHtml] = useState<string>(() => (initial?.html ? sanitize(initial.html) : ""));
  const [busy, setBusy] = useState<"" | "draft" | "docx" | "pdf">("");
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
    }
  }, [html]);

  // Gõ xong ~1 giây -> báo ra ngoài để lưu vào Lịch sử
  const timer = useRef<number | undefined>(undefined);
  function onInput() {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const h = ed.current?.innerHTML || "";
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
    try {
      const r = await api.post("/translate/manual-draft", { doc: docText, context, quality }, { timeout: 5 * 60 * 1000 });
      onUsage?.(r.data.usage);
      const h = sanitize(aiToHtml(r.data.manual));
      setHtml(h);
      onChangeRef.current?.({ html: h, updatedAt: new Date().toISOString() });
      setMsg({ type: "ok", text: "AI đã soạn xong. Chạm vào nội dung để sửa trực tiếp." });
    } catch (e) {
      setMsg({ type: "err", text: errMsg(e) });
    } finally {
      setBusy("");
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
          <button
            onClick={makeDraft}
            disabled={!!busy || !docText.trim()}
            className="mt-3 h-12 w-full rounded-xl bg-indigo-600 text-[15px] font-semibold text-white active:bg-indigo-700 disabled:opacity-50"
          >
            {busy === "draft" ? "AI đang soạn… (khoảng 1 phút)" : "✨ AI soạn hướng dẫn vận hành"}
          </button>
        </div>
        {msg && <div className={`rounded-xl px-3 py-2 text-sm ${msg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</div>}
      </div>
    );
  }

  // ------------------------------------------------------------ đang sửa
  return (
    <div className="space-y-3 pb-24 md:pb-4">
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
          onFocus={() => document.execCommand("defaultParagraphSeparator", false, "p")}
          onPaste={(e) => {
            // dán: chỉ lấy chữ thuần để không kéo theo định dạng lạ từ web / Word
            e.preventDefault();
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
          className={editorCls}
        />
      </div>

      <button onClick={makeDraft} disabled={!!busy} className="w-full text-center text-sm text-slate-500 underline disabled:opacity-50">
        {busy === "draft" ? "AI đang soạn lại…" : "↻ Cho AI soạn lại từ đầu"}
      </button>

      {msg && <div className={`rounded-xl px-3 py-2 text-sm ${msg.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</div>}

      {/* nút dính đáy màn hình trên điện thoại */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-white px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 md:static md:border-0 md:p-0">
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
      </div>
    </div>
  );
};

export default ManualPanel;
