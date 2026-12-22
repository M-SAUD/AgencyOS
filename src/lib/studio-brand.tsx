import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type StudioBrand = { name: string; shortName: string; logoPath: string; marketingEnabled: boolean };
const fallback: StudioBrand = { name: "Studio workspace", shortName: "Studio", logoPath: "", marketingEnabled: false };
const StudioBrandContext = createContext<StudioBrand>(fallback);

export function StudioBrandProvider({ children }: { children: ReactNode }) {
  const [brand, setBrand] = useState<StudioBrand>(fallback);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/branding", { signal: controller.signal, credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error("branding_unavailable");
        return response.json() as Promise<StudioBrand>;
      })
      .then((value) => { if (!controller.signal.aborted) setBrand(value); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(() => {
    document.title = brand.name;
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (icon) icon.href = brand.logoPath || "/studio-icon.svg";
  }, [brand.name, brand.logoPath]);
  return <StudioBrandContext.Provider value={brand}>{children}</StudioBrandContext.Provider>;
}

export function useStudioBrand() { return useContext(StudioBrandContext); }
