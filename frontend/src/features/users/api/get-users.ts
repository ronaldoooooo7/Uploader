import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import type { Page, User } from "@/types/api";

export const usersKey = ["managed-users"] as const;

export function useUsers(params: URLSearchParams) {
  return useQuery({
    queryKey: [...usersKey, params.toString()],
    queryFn: async () => (await api.get<Page<User>>("/auth/users/", { params })).data,
    placeholderData: keepPreviousData,
  });
}

export async function createUser(input: { username?: string; email?: string }) {
  return (await api.post<{ user: User; password: string }>("/auth/users/", input)).data;
}

export async function setUserStatus(user: User, confirmActiveUploads = false) {
  await api.patch(
    `/auth/users/${user.id}/`,
    { is_active: !user.is_active },
    {
      params: confirmActiveUploads ? { confirm_active_uploads: true } : undefined,
    },
  );
}

export async function getUserUploadPreview(id: number) {
  return (await api.get<{ active_uploads: number }>(`/auth/users/${id}/`)).data;
}

export async function deleteUser(id: number, confirmActiveUploads: boolean) {
  await api.delete(`/auth/users/${id}/`, {
    params: confirmActiveUploads ? { confirm_active_uploads: true } : undefined,
  });
}
