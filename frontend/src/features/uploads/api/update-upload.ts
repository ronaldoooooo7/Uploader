import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import type { MutationConfig } from "@/lib/react-query";
import type { Upload, UploadMeta } from "@/types/api";

import { uploadsQueryKey } from "./get-uploads";

export const updateUpload = async ({
  id,
  data,
}: {
  id: string;
  data: Partial<UploadMeta>;
}): Promise<Upload> => {
  const { data: upload } = await api.patch<Upload>(`/uploads/${id}/`, data);
  return upload;
};

export const useUpdateUpload = (mutationConfig?: MutationConfig<typeof updateUpload>) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...mutationConfig,
    mutationFn: updateUpload,
    onSuccess: (...args) => {
      void queryClient.invalidateQueries({ queryKey: uploadsQueryKey });
      mutationConfig?.onSuccess?.(...args);
    },
  });
};
