import { useEffect, useState, useRef, type ReactNode } from "react";
import { studioApi } from "@/lib/studio-api";

export type Actor = {
  id: string;
  displayName: string;
  globalRole: string;
  email: string;
  avatarUrl?: string | null;
};
export type Terms = {
  description: string;
  priceMinor: number | null;
  currency: string | null;
  interval: string;
  lanes: number;
  services?: string[];
  turnaroundDays?: number | null;
  durationMonths?: number | null;
  taxBps?: number;
  pricing?: string;
  percentage?: number;
};
export type Product = {
  id: string;
  name: string;
  kind: string;
  archived: number;
  version_id: string;
  number: number;
  terms: Terms;
};
export type Agreement = {
  id: string;
  name: string;
  kind: string;
  state: string;
  version: number;
  starts_on: string;
  ends_on: string | null;
  terms: Terms;
  project_id: string | null;
  parent_id: string | null;
};
export type Invoice = {
  id: string;
  number: string | null;
  state: string;
  currency: string;
  total_minor: number;
  paid_minor: number;
  credit_minor?: number;
  due_on: string;
  lines_json: string;
};
export type Company = Record<string, string | number[] | string[]>;
export const money = (n: number | null, c: string | null) =>
  n === null || !c
    ? "Price not configured"
    : new Intl.NumberFormat("en", { style: "currency", currency: c }).format(
        n / 100,
      );
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="studio-notice" role="status">
      {children}
    </p>
  );
}
export function Heading({
  title,
  copy,
  action,
}: {
  title: string;
  copy: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{copy}</p>
      </div>
      {action}
    </div>
  );
}
export function useResource<T>(url: string, initial: T) {
  const urlRef = useRef(url);
  urlRef.current = url;
  const [data, setData] = useState<T>(initial),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const reload = async () => {
    try {
      const next = await studioApi<T>(url);
      if (urlRef.current === url) {
        setData(next);
        setError("");
      }
    } catch (e) {
      if (urlRef.current === url) setError(String(e));
    } finally {
      if (urlRef.current === url) setLoading(false);
    }
  };
  useEffect(() => {
    setLoading(true);
    void reload();
  }, [url]);
  return { data, error, loading, reload, setError };
}
export function useAction(reload?: () => Promise<void>) {
  const [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>, success = "Saved") => {
    setBusy(true);
    setError("");
    try {
      await action();
      await reload?.();
      setMessage(success);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      setError(reason);
      setMessage(reason);
    } finally {
      setBusy(false);
    }
  };
  return { message, error, busy, run };
}
export type DeletionRequest = { id: string; state: "open" | "in_review" | "completed" | "declined"; resolution: string | null };
