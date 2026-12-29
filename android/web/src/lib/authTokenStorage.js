const TOKEN_KEY = "fooda-session-v1";
const TAB_ID_KEY = "fooda-tab-session-id-v1";

function createTabId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function createAuthTokenStorage(
  persistentStorage,
  legacyStorage,
  { tabScoped = false, tabIdentityStorage = legacyStorage } = {},
) {
  let scopedTokenKey = TOKEN_KEY;

  if (tabScoped) {
    let tabId = tabIdentityStorage.getItem(TAB_ID_KEY);
    if (!tabId) {
      tabId = createTabId();
      tabIdentityStorage.setItem(TAB_ID_KEY, tabId);
    }
    scopedTokenKey = `${TOKEN_KEY}:${tabId}`;
  }

  return {
    get() {
      const token = persistentStorage.getItem(scopedTokenKey);
      if (token) return token;

      const legacyTabToken = legacyStorage.getItem(TOKEN_KEY);
      const sharedLegacyToken = tabScoped
        ? persistentStorage.getItem(TOKEN_KEY)
        : null;
      const legacyToken = legacyTabToken || sharedLegacyToken;
      if (!legacyToken) return null;

      persistentStorage.setItem(scopedTokenKey, legacyToken);
      legacyStorage.removeItem(TOKEN_KEY);
      if (sharedLegacyToken) persistentStorage.removeItem(TOKEN_KEY);
      return legacyToken;
    },
    set(token) {
      if (token) persistentStorage.setItem(scopedTokenKey, token);
      else persistentStorage.removeItem(scopedTokenKey);
      legacyStorage.removeItem(TOKEN_KEY);
      if (tabScoped) persistentStorage.removeItem(TOKEN_KEY);
    },
  };
}
