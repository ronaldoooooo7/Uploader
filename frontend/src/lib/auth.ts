// Session: current user, login and logout.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

export const useUser = () => useQuery({ queryKey: userQueryKey, queryFn: getUser, staleTime: Infinity });

export const useLogin = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: login,
    onSuccess: (user) => queryClient.setQueryData(userQueryKey, user),
  });
};

export const useLogout = () => {
  const queryClient = useQueryClient();
  return () => {
    authTokens.clear();
    queryClient.clear();
    queryClient.setQueryData(userQueryKey, null);
  };
};
