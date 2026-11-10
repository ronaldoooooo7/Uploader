// JWT storage. localStorage can throw (private mode, blocked storage), so every access is guarded.
const ACCESS = "uploader.access";
const REFRESH = "uploader.refresh";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const authTokens = {
  access: (): string | null => storage()?.getItem(ACCESS) ?? null,
  refresh: (): string | null => storage()?.getItem(REFRESH) ?? null,
  set(access: string, refresh?: string) {
    storage()?.setItem(ACCESS, access);
    if (refresh) storage()?.setItem(REFRESH, refresh);
  },
  clear() {
    storage()?.removeItem(ACCESS);
    storage()?.removeItem(REFRESH);
  },
};
