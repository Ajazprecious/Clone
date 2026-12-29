let scriptPromise;

export function loadFlutterwaveInline() {
  if (typeof window === "undefined")
    return Promise.reject(new Error("Flutterwave checkout requires a browser"));
  if (typeof window.FlutterwaveCheckout === "function")
    return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.flutterwave.com/v3.js";
    script.async = true;
    script.onload = () => {
      if (typeof window.FlutterwaveCheckout === "function") resolve();
      else {
        scriptPromise = null;
        reject(new Error("Flutterwave checkout did not load correctly"));
      }
    };
    script.onerror = () => {
      scriptPromise = null;
      script.remove();
      reject(new Error("Could not load Flutterwave checkout"));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}
