import { QueryClient } from "@tanstack/react-query";
export const queryClientInstance = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      staleTime: 30000,
      gcTime: 300000,
      retry: (n, e) => ![401, 403, 409, 422].includes(e?.status) && n < 1,
    },
  },
});
// Never persist private dashboards/chat/order data into a shared browser cache.
if (typeof window !== "undefined") {
  localStorage.removeItem("fooda-rq-cache-v1");
  window.addEventListener("fooda:session", () => queryClientInstance.clear());
}
