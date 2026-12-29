"use client";

export function matches(item: object, query: string) {
  const q = query.trim().toLowerCase();
  return !q || Object.values(item).some((v) => typeof v !== "object" && String(v).toLowerCase().includes(q));
}

export function Search({ label, value, set }: { label: string; value: string; set: (v: string) => void }) {
  return (
    <div className="line">
      <label>
        {label}
        <input type="search" value={value} onChange={(e) => set(e.target.value)} />
      </label>
      {value && (
        <button type="button" className="quiet" onClick={() => set("")}>
          Clear
        </button>
      )}
    </div>
  );
}
