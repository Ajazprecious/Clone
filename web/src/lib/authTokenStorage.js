export function createAuthTokenStorage(persistentStorage, legacyStorage) {
  return {
    get() {
      const token = persistentStorage.getItem("fooda-session-v1");
      if (token) return token;

      const legacyToken = legacyStorage.getItem("fooda-session-v1");
      if (!legacyToken) return null;

      persistentStorage.setItem("fooda-session-v1", legacyToken);
      legacyStorage.removeItem("fooda-session-v1");
      return legacyToken;
    },
    set(token) {
      if (token) persistentStorage.setItem("fooda-session-v1", token);
      else persistentStorage.removeItem("fooda-session-v1");
      legacyStorage.removeItem("fooda-session-v1");
    },
  };
}
