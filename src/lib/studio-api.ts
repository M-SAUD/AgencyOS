export async function studioApi<T = Record<string, unknown>>(
  url: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: "same-origin",
    ...(data instanceof FormData
      ? { body: data }
      : data === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      String(result.error ?? "Request failed").replaceAll("_", " "),
    );
  return result as T;
}
