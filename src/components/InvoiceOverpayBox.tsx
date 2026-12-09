// src/components/InvoiceOverpayBox.tsx
// ✅ Hoá đơn bán khách TRẢ DƯ: phần dư đã thành tiền của khách (phiếu cọc gắn hoá đơn này).
//    Hiện số dư còn lại + nút "Hoàn tiền cho khách" -> lập phiếu chi hoàn lại đúng số dư đó.
//    Muốn trừ vào hoá đơn khác: mở hoá đơn kia, ô "Tiền cọc của khách" sẽ hiện số này.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { postOnce } from "../api/client";
import api from "../api/client";

type Acc = { id: string; name: string; isActive?: boolean };
type Dep = {
  id: string;
  code: string | null;
  date: string;
  amount: number;
  applied: number;
  refunded: number;
  remaining: number;
  account?: { id: string; name: string } | null;
  allocations?: Array<{ invoiceId: string; invoiceCode: string | null; amount: number }>;
};

const money = (n: number) => Math.round(Number(n || 0)).toLocaleString("vi-VN");
const parseMoney = (s: string) => Number(String(s || "").replace(/[^\d]/g, "")) || 0;
const todayVN = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const InvoiceOverpayBox: React.FC<{
  invoiceId: string;
  invoiceCode?: string;
  accounts: Acc[];
  canRefund: boolean;
  /** mở sẵn form hoàn tiền (bấm "Hoàn tiền" từ danh sách hoá đơn) */
  autoOpen?: boolean;
  /** báo lại cho trang hoá đơn: còn bao nhiêu tiền dư chưa xử lý */
  onDone?: () => void;
}> = ({ invoiceId, invoiceCode, accounts, canRefund, autoOpen, onDone }) => {
  const [items, setItems] = useState<Dep[]>([]);
  const [form, setForm] = useState<{ dep: Dep; amount: string; accountId: string; date: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const autoDone = useRef(false);
  const load = useCallback(async () => {
    try {
      const r = await api.get("/deposits", { params: { fromInvoiceId: invoiceId, all: "1" } });
      const list: Dep[] = Array.isArray(r.data?.items) ? r.data.items : [];
      setItems(list);
      // mở sẵn form hoàn tiền cho phiếu còn dư đầu tiên
      const dep = list.find((d) => d.remaining > 0.5);
      if (autoOpen && !autoDone.current && dep) {
        autoDone.current = true;
        setForm({ dep, amount: money(dep.remaining), accountId: dep.account?.id || "", date: todayVN(), note: "" });
      }
    } catch {
      setItems([]);
    }
  }, [invoiceId, autoOpen]);
  useEffect(() => {
    load();
  }, [load]);

  if (!items.length) return null;
  const total = items.reduce((s, d) => s + Number(d.amount || 0), 0);
  const remaining = items.reduce((s, d) => s + Number(d.remaining || 0), 0);
  const activeAccs = accounts.filter((a) => a.isActive !== false);

  async function submit() {
    if (!form) return;
    const amount = parseMoney(form.amount);
    if (!(amount > 0)) return setMsg({ ok: false, text: "Nhập số tiền hoàn." });
    if (amount > form.dep.remaining + 0.5) return setMsg({ ok: false, text: `Chỉ còn ${money(form.dep.remaining)} đ để hoàn.` });
    if (!form.accountId) return setMsg({ ok: false, text: "Chọn quỹ / tài khoản chi tiền." });
    setBusy(true);
    setMsg(null);
    try {
      const r = await postOnce(`/deposits/${form.dep.id}/refund`, {
        amount,
        accountId: form.accountId,
        date: form.date,
        note: form.note.trim() || `Hoàn tiền khách trả dư HĐ ${invoiceCode || ""}`.trim(),
      });
      setMsg({ ok: true, text: `Đã lập phiếu chi ${r.data?.data?.code || ""} hoàn ${money(amount)} đ cho khách.` });
      setForm(null);
      await load();
      onDone?.();
    } catch (e) {
      const err = e as { message?: string; response?: { data?: { message?: string } } };
      setMsg({ ok: false, text: err?.response?.data?.message || err?.message || "Không hoàn được tiền." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 12, border: "1px solid #c7d2fe", background: "#eef2ff", borderRadius: 12, padding: 12, fontSize: 14 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <b style={{ color: "#3730a3" }}>Khách trả dư {money(total)} đ</b>
          <span style={{ color: "#475569" }}>
            {" "}
            — {remaining > 0.5 ? (
              <>
                còn <b>{money(remaining)} đ</b> là tiền của khách
              </>
            ) : (
              "đã xử lý hết"
            )}
          </span>
        </div>
        {canRefund && remaining > 0.5 && !form && (
          <button
            type="button"
            onClick={() => {
              const dep = items.find((d) => d.remaining > 0.5)!;
              setMsg(null);
              setForm({
                dep,
                amount: money(dep.remaining),
                accountId: dep.account?.id && activeAccs.some((a) => a.id === dep.account!.id) ? dep.account.id : activeAccs[0]?.id || "",
                date: todayVN(),
                note: "",
              });
            }}
            style={{ height: 40, padding: "0 14px", borderRadius: 8, border: 0, background: "#4f46e5", color: "#fff", fontWeight: 600, cursor: "pointer" }}
          >
            Hoàn tiền cho khách
          </button>
        )}
      </div>

      {items.map((d) => (
        <div key={d.id} style={{ marginTop: 6, fontSize: 12.5, color: "#475569" }}>
          Phiếu {d.code || "—"}: {money(d.amount)} đ
          {d.applied > 0 && (
            <>
              {" "}
              · đã trừ vào HĐ{" "}
              {(d.allocations || []).map((a, i) => (
                <React.Fragment key={a.invoiceId + i}>
                  {i > 0 && ", "}
                  <Link to={`/invoices/${a.invoiceId}`} style={{ color: "#0369a1" }}>
                    {a.invoiceCode || "?"}
                  </Link>
                </React.Fragment>
              ))}{" "}
              ({money(d.applied)} đ)
            </>
          )}
          {d.refunded > 0 && <> · đã hoàn khách {money(d.refunded)} đ</>}
          {d.remaining > 0.5 && <> · còn {money(d.remaining)} đ</>}
        </div>
      ))}
      {remaining > 0.5 && (
        <div style={{ marginTop: 6, fontSize: 12, color: "#64748b" }}>
          Muốn trừ vào hoá đơn sau: mở hoá đơn đó, mục tiền cọc của khách sẽ hiện số tiền này.
        </div>
      )}

      {form && (
        <div style={{ marginTop: 10, display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", alignItems: "end" }}>
          <label style={{ display: "grid", gap: 4, fontSize: 12.5 }}>
            Số tiền hoàn
            <input
              inputMode="numeric"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: money(parseMoney(e.target.value)) })}
              style={{ height: 40, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 10px", textAlign: "right", fontSize: 16 }}
            />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 12.5 }}>
            Chi từ
            <select
              value={form.accountId}
              onChange={(e) => setForm({ ...form, accountId: e.target.value })}
              style={{ height: 40, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 8px", fontSize: 15 }}
            >
              <option value="">— chọn quỹ / tài khoản —</option>
              {activeAccs.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 12.5 }}>
            Ngày
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              style={{ height: 40, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 8px", fontSize: 15 }}
            />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 12.5, gridColumn: "1 / -1" }}>
            Ghi chú
            <input
              value={form.note}
              placeholder={`Hoàn tiền khách trả dư HĐ ${invoiceCode || ""}`}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              style={{ height: 40, borderRadius: 8, border: "1px solid #cbd5e1", padding: "0 10px", fontSize: 15 }}
            />
          </label>
          <div style={{ display: "flex", gap: 8, gridColumn: "1 / -1" }}>
            <button
              type="button"
              disabled={busy}
              onClick={() => setForm(null)}
              style={{ flex: 1, height: 42, borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", cursor: "pointer" }}
            >
              Huỷ
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={submit}
              style={{ flex: 1, height: 42, borderRadius: 8, border: 0, background: "#4f46e5", color: "#fff", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}
            >
              {busy ? "Đang lập phiếu…" : "Lập phiếu chi hoàn tiền"}
            </button>
          </div>
        </div>
      )}
      {msg && <div style={{ marginTop: 8, fontSize: 13, color: msg.ok ? "#047857" : "#be123c" }}>{msg.text}</div>}
    </div>
  );
};

export default InvoiceOverpayBox;