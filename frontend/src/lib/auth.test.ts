import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it } from "vitest";

import { clearUserSession, userQueryKey } from "./auth";
import { authTokens } from "./auth-tokens";

it("notifies the active session observer when removing a revoked user's cached data", () => {
  const client = new QueryClient();
  const user = { username: "alice" };
  client.setQueryData(userQueryKey, user);
  client.setQueryData(["uploads"], ["private upload"]);
  authTokens.set("access", "refresh");

  const observer = new QueryObserver(client, {
    queryKey: userQueryKey,
    queryFn: async () => user,
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    clearUserSession(client);
    expect(observer.getCurrentResult().data).toBeNull();
    expect(client.getQueryData(["uploads"])).toBeUndefined();
    expect(authTokens.access()).toBeNull();
  } finally {
    unsubscribe();
    client.clear();
  }
});
