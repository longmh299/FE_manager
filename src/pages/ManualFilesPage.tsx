// src/pages/ManualFilesPage.tsx
// ✅ File HDSD (hướng dẫn sử dụng): thư viện chung, ai cũng xem và tải về được.
//  - File được đưa vào từ Dịch tài liệu → tab "HD vận hành" → nút "Tải lên HDSD",
//    hoặc tự soạn cùng AI: nút "+ Tạo HDSD" (trang ManualCreatePage).
//  - Xem nhanh file Word ngay trên trang, tải về (Email / Mobile trên header là của người tải).
//  - Đổi tên: quản trị, kế toán. Xoá: quản trị.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

type ManualFile = {
  id: string;
  title: string;
  machineCode: string | null;
  fileName: string;
  mimeType: string;
  fileSize: number;
  uploadedByName: string | null;
  createdAt: string;
  updatedAt: string;
};

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const viDate = (s: string) => new Date(s).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
function errMsg(e: unknown) {
  const err = e as { message?: string; response?: { data?: { message?: string } } };
  return err?.response?.data?.message || err?.message || "Có lỗi xảy ra";
}

const ManualFilesPage: React.FC = () => {
  const { user } = useAuth();
  const role = String(user?.role || "").toLowerCase();
  const isAdmin = role === "admin";
  const canRename = isAdmin || role === "accountant";

  const [q, setQ] = useState("");
  const [items, setItems] = useState<ManualFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [view, setView] = useState<ManualFile | null>(null);
  const [edit, setEdit] = useState<{ f: ManualFile; title: string; machineCode: string } | null>(null);
  const viewRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (kw: string) => {
    setLoading(true);
    try {
      const { data } = await api.get("/manual-files", { params: { q: kw || undefined } });
      setItems(Array.isArray(data?.items) ? data.items : []);
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) });
    } finally {
      setLoading(false);
    }
  }, []);

  // tìm khi gõ (chờ 300ms)
  useEffect(() => {
    const t = window.setTimeout(() => load(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q, load]);

  async function fetchFile(f: ManualFile) {
    const r = await api.get(`/manual-files/${f.id}/file`, { responseType: "blob", timeout: 2 * 60 * 1000 });
    return r.data as Blob;
  }

  async function download(f: ManualFile) {
    setBusyId(f.id);
    setMsg(null);
    try {
      const blob = await fetchFile(f);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = f.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) });
    } finally {
      setBusyId("");
    }
  }

  // xem nhanh file Word ngay trên trang
  useEffect(() => {
    if (!view) return;
    let alive = true;
    (async () => {
      const box = viewRef.current;
      if (!box) return;
      box.innerHTML = '<div style="padding:40px;text-align:center;color:#64748b">Đang mở file…</div>';
      try {
        const blob = await fetchFile(view);
        const { renderAsync } = await import("docx-preview");
        if (!alive || !viewRef.current) return;
        viewRef.current.innerHTML = "";
        await renderAsync(blob, viewRef.current, undefined, { inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true });
      } catch (e) {
        if (alive && viewRef.current) viewRef.current.textContent = `Không mở được file: ${errMsg(e)}`;
      }
    })();
    return () => {
      alive = false;
    };
  }, [view]);

  async function saveEdit() {
    if (!edit) return;
    if (!edit.title.trim()) return setMsg({ ok: false, text: "Nhập tên hướng dẫn." });
    setBusyId(edit.f.id);
    try {
      await api.patch(`/manual-files/${edit.f.id}`, { title: edit.title.trim(), machineCode: edit.machineCode.trim() || null });
      setEdit(null);
      setMsg({ ok: true, text: "Đã đổi tên." });
      load(q.trim());
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) });
    } finally {
      setBusyId("");
    }
  }

  async function remove(f: ManualFile) {
    if (!window.confirm(`Xoá "${f.title}" khỏi File HDSD? Không khôi phục được.`)) return;
    setBusyId(f.id);
    try {
      await api.delete(`/manual-files/${f.id}`);
      setMsg({ ok: true, text: `Đã xoá "${f.title}".` });
      load(q.trim());
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) });
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold text-slate-800">File HDSD</h1>
        <span className="text-sm text-slate-500">Hướng dẫn sử dụng, vận hành máy. Ai cũng xem và tải về được.</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-[16px] focus:border-sky-500 focus:outline-none"
          placeholder="Tìm theo tên hướng dẫn hoặc mã máy…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Link to="/manual-files/new" className="h-11 rounded-lg bg-indigo-600 px-3 text-sm font-semibold leading-[44px] text-white hover:bg-indigo-700">
          + Tạo HDSD
        </Link>
        <Link to="/translate" className="h-11 rounded-lg border px-3 text-sm leading-[44px] text-sky-700 hover:bg-sky-50">
          Tạo từ Dịch tài liệu
        </Link>
      </div>

      {msg && <div className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>{msg.text}</div>}

      {!loading && items.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-slate-500">
          {q.trim() ? "Không tìm thấy hướng dẫn nào." : "Chưa có file nào. Bấm “+ Tạo HDSD” để soạn cùng AI, hoặc tải lên từ Dịch tài liệu → tab HD vận hành."}
        </div>
      ) : (
        <div className="divide-y rounded-xl border bg-white">
          {items.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-sky-50 text-lg" aria-hidden="true">
                📘
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-medium text-slate-900">{f.title}</div>
                <div className="text-xs text-slate-500">
                  {f.machineCode ? <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">{f.machineCode}</span> : null}
                  Cập nhật {viDate(f.updatedAt)}
                  {f.uploadedByName ? ` · ${f.uploadedByName}` : ""} · {size(f.fileSize)}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {f.mimeType === DOCX && (
                  <button type="button" onClick={() => setView(f)} className="h-10 rounded-lg border px-3 text-sm hover:bg-slate-50">
                    Xem
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyId === f.id}
                  onClick={() => download(f)}
                  className="h-10 rounded-lg bg-sky-600 px-3 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-60"
                >
                  {busyId === f.id ? "Đang tải…" : "⬇ Tải về"}
                </button>
                {canRename && (
                  <button
                    type="button"
                    onClick={() => setEdit({ f, title: f.title, machineCode: f.machineCode || "" })}
                    className="h-10 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"
                  >
                    Đổi tên
                  </button>
                )}
                {isAdmin && (
                  <button type="button" disabled={busyId === f.id} onClick={() => remove(f)} className="h-10 rounded-lg px-3 text-sm text-rose-600 hover:bg-rose-50">
                    Xoá
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* xem nhanh */}
      {view && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/60" onClick={() => setView(null)}>
          <div className="flex items-center gap-2 bg-white px-4 py-2" onClick={(e) => e.stopPropagation()}>
            <div className="min-w-0 flex-1 truncate font-medium">{view.title}</div>
            <button type="button" onClick={() => download(view)} className="h-10 rounded-lg bg-sky-600 px-3 text-sm font-medium text-white">
              ⬇ Tải về
            </button>
            <button type="button" onClick={() => setView(null)} className="h-10 rounded-lg px-3 text-slate-600 hover:bg-slate-100" aria-label="Đóng">
              ✕
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto bg-slate-200 p-2" onClick={(e) => e.stopPropagation()}>
            <div ref={viewRef} />
          </div>
        </div>
      )}

      {/* đổi tên */}
      {edit && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={() => setEdit(null)}>
          <div className="w-full max-w-md space-y-3 rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="text-base font-semibold">Đổi tên hướng dẫn</div>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Tên</span>
              <input className="h-11 w-full rounded-lg border px-3 text-[16px]" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Mã máy</span>
              <input className="h-11 w-full rounded-lg border px-3 text-[16px]" value={edit.machineCode} onChange={(e) => setEdit({ ...edit, machineCode: e.target.value })} />
            </label>
            <div className="flex gap-2">
              <button onClick={() => setEdit(null)} className="h-11 flex-1 rounded-xl border font-medium">
                Huỷ
              </button>
              <button onClick={saveEdit} disabled={busyId === edit.f.id} className="h-11 flex-1 rounded-xl bg-sky-600 font-semibold text-white disabled:opacity-60">
                Lưu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ManualFilesPage;