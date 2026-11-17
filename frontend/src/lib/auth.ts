// Session: current user, login and logout.
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { AuthTokens, User } from "@/types/api";

import { api } from "./api-client";
import { ApiError } from "./api-error";
import { authTokens } from "./auth-tokens";

export const userQueryKey = ["auth", "me"] as const;

export const getUser = async (): Promise<User | null> => {
  if (!authTokens.access()) return null;
  try {
    const { data } = await api.get<User>("/auth/me/");
    return data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
};

export const login = async (credentials: { username: string; password: string }): Promise<User> => {
  const { data } = await api.post<AuthTokens>("/auth/token/", credentials, { skipAuth: true });
  authTokens.set(data.access, data.refresh);
  const user = await getUser();
  if (!user) throw new ApiError(401, "not_authenticated", "Login failed.");
  return user;
};

export const useUser = () =>
  useQuery({
    queryKey: userQueryKey,
    queryFn: getUser,
    staleTime: 15_000,
    refetchInterval: (query) => (query.state.data ? 15_000 : false),
  });

export const useLogin = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: login,
    onSuccess: (user) => queryClient.setQueryData(userQueryKey, user),
  });
};

export function useUpdateEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (email: string) => (await api.patch<User>("/auth/me/", { email })).data,
    async onSuccess(user) {
      await queryClient.cancelQueries({ queryKey: userQueryKey });
      queryClient.setQueryData<User | null>(userQueryKey, (current) =>
        current?.id === user.id ? user : current,
      );
    },
  });
}

export function clearUserSession(queryClient: QueryClient) {
  authTokens.clear();
  // Keep the live session observer attached so protected routes see the logout.
  queryClient.setQueryData(userQueryKey, null);
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== userQueryKey[0] });
  queryClient.getMutationCache().clear();
}

export const useLogout = () => {
  const queryClient = useQueryClient();
  return () => clearUserSession(queryClient);
};
