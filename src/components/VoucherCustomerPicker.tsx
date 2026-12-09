// src/components/VoucherCustomerPicker.tsx
// ✅ Phiếu thu / chi ở trang Quỹ: gắn khách hàng (không bắt buộc).
//  Chọn khách = đi vào SỐ DƯ của khách (tiền dư / tiền cọc):
//  - Phiếu THU: cộng vào số dư (thành phiếu cọc) -> trừ vào hoá đơn sau hoặc trả lại.
//  - Phiếu CHI: trừ số dư (lập phiếu hoàn cọc), không được chi quá số dư.
import React, { useEffect, useRef, useState } from "react";
import api from "../api/client";

export type VoucherCustomer = { id: string; name: string; code?: string | null } | null;

const money = (n: number) => Math.round(Number(n || 0)).toLocaleString("vi-VN");

const VoucherCustomerPicker: React.FC<{
  type: "RECEIPT" | "PAYMENT";
  value: VoucherCustomer;
  onChange: (v: { partner: VoucherCustomer; useCredit: boolean; credit: number }) => void;
  inputCls: string;
  labelCls: string;
}> = ({ type, value, onChange, inputCls, labelCls }) => {
  const [q, setQ] = useState("");
  const [list, setList] = useState<NonNullable<VoucherCustomer>[]>([]);
  const [creditRaw, setCredit] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  // tìm khách (gõ từ 2 ký tự)
  useEffect(() => {
    window.clearTimeout(timer.current);
    const kw = q.trim();
    if (value || kw.length < 2) return;
    timer.current = window.setTimeout(() => {
      api
        .get("/partners", { params: { q: kw, page: 1, pageSize: 10 } })
        .then((r) => {
          const b = r.data;
          const arr = Array.isArray(b?.data) ? b.data : Array.isArray(b?.items) ? b.items : Array.isArray(b) ? b : [];
          setList(
            arr
              .slice(0, 10)
              .map((p: { id: string | number; name?: string; code?: string | null }) => ({ id: String(p.id), name: String(p.name || ""), code: p.code ?? null }))
          );
        })
        .catch(() => setList([]));
    }, 250);
    return () => window.clearTimeout(timer.current);
  }, [q, value]);

  // tiền dư / tiền cọc khách đang có
  useEffect(() => {
    if (!value) return;
    let alive = true;
    api
      .get("/deposits", { params: { partnerId: value.id, type: "RECEIPT" } })
      .then((r) => {
        if (!alive) return;
        const c = Number(r.data?.totalRemaining || 0);
        setCredit(c);
        // phiếu chi cho khách đang có tiền dư: mặc định trả từ tiền dư
        onChangeRef.current({ partner: value, useCredit: true, credit: c });
      })
      .catch(() => alive && setCredit(0));
    return () => {
      alive = false;
    };
  }, [value, type]);

  // không chọn khách / chưa gõ đủ: không hiện gợi ý, không có tiền dư
  const credit = value ? creditRaw : 0;
  const shown = value || q.trim().length < 2 ? [] : list;

  return (
    <div className="space-y-2">
      <span className={labelCls}>Khách hàng (không bắt buộc)</span>
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
          <span className="truncate font-medium">
            {value.name}
            {value.code ? <span className="ml-1 text-slate-500">({value.code})</span> : null}
          </span>
          <button
            type="button"
            className="shrink-0 rounded px-2 text-slate-500 hover:bg-slate-200"
            onClick={() => {
              setQ("");
              onChange({ partner: null, useCredit: false, credit: 0 });
            }}
            aria-label="Bỏ chọn khách"
          >
            ✕
          </button>
        </div>
      ) : (
        <div className="relative">
          <input className={inputCls} value={q} placeholder="Gõ tên, mã hoặc SĐT khách…" onChange={(e) => setQ(e.target.value)} />
          {shown.length > 0 && (
            <div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
              {shown.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="block w-full px-3 py-2 text-left text-sm hover:bg-sky-50"
                  onClick={() => {
                    setList([]);
                    setQ("");
                    onChange({ partner: p, useCredit: true, credit: 0 });
                  }}
                >
                  {p.name}
                  {p.code ? <span className="ml-1 text-slate-500">({p.code})</span> : null}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ✅ chọn khách = đi vào số dư của khách */}
      {value && type === "PAYMENT" &&
        (credit > 0.5 ? (
          <p className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
            Trừ vào <b>số dư của khách</b> (đang có {money(credit)} đ) — trả lại tiền khách trả dư / tiền cọc.
          </p>
        ) : (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Khách <b>không có số dư</b> để trả lại. Muốn chi khoản khác thì bỏ chọn khách, ghi tên ở ô Người nhận.
          </p>
        ))}
      {value && type === "RECEIPT" && (
        <p className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
          Cộng vào <b>số dư của khách</b>
          {credit > 0.5 ? <> (đang có {money(credit)} đ)</> : null}: trừ vào hoá đơn sau, hoặc trả lại khách. Thu tiền nợ hoá đơn thì lập ở hoá đơn
          hay trang Công nợ.
        </p>
      )}
    </div>
  );
};

export default VoucherCustomerPicker;