import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import type { MutationConfig } from "@/lib/react-query";

import { abortUpload } from "../utils/upload-runner";
import { uploadsQueryKey } from "./get-uploads";

export const deleteUpload = async (id: string): Promise<void> => {
  await api.delete(`/uploads/${id}/`);
  abortUpload(id);
};

export const useDeleteUpload = (mutationConfig?: MutationConfig<typeof deleteUpload>) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...mutationConfig,
    mutationFn: deleteUpload,
    onSuccess: (...args) => {
      void queryClient.invalidateQueries({ queryKey: uploadsQueryKey });
      mutationConfig?.onSuccess?.(...args);
    },
  });
};
