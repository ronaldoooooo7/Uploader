import { useMutation, useQuery } from "@tanstack/react-query";
import { Alert, Button, Modal, Space, Spin } from "antd";
import { useState } from "react";

import { ApiError, describeError } from "@/lib/api-error";
import type { User } from "@/types/api";

import { deleteUser, getUserUploadPreview, setUserStatus } from "../api/get-users";

export function UserRemovalDialog({
  user,
  onClose,
  onDone,
  action,
}: {
  user: User;
  onClose: () => void;
  onDone: () => Promise<void>;
  action: "Delete" | "Deactivate";
}) {
  const [reportedUploads, setReportedUploads] = useState(0);
  const preview = useQuery({
    queryKey: ["user-upload-preview", user.id],
    queryFn: () => getUserUploadPreview(user.id),
    gcTime: 0,
    retry: false,
  });
  const active = Math.max(preview.data?.active_uploads ?? 0, reportedUploads);
  const remove = useMutation({
    mutationFn: () =>
      action === "Delete" ? deleteUser(user.id, active > 0) : setUserStatus(user, active > 0),
    async onSuccess() {
      await onDone();
      onClose();
    },
    onError(error) {
      if (error instanceof ApiError && error.code === "active_uploads_require_confirmation") {
        setReportedUploads(Number(error.data.active_uploads) || 1);
      }
    },
  });
  const confirmationRequired =
    remove.error instanceof ApiError && remove.error.code === "active_uploads_require_confirmation";

  return (
    <Modal
      open
      title={`${action} ${user.username}?`}
      okText={active > 0 ? `${action} and cancel uploads` : action}
      okButtonProps={{ danger: true, disabled: !preview.isSuccess || preview.isFetching }}
      confirmLoading={remove.isPending}
      onOk={() => remove.mutate()}
      onCancel={remove.isPending ? undefined : onClose}
      closable={!remove.isPending}
      mask={{ closable: !remove.isPending }}
      cancelButtonProps={{ disabled: remove.isPending }}
      keyboard={!remove.isPending}
    >
      <Space orientation="vertical">
        {preview.isFetching && <Spin size="small" aria-label="Checking for active uploads" />}
        {preview.isError && (
          <Alert
            type="error"
            showIcon
            title="Unable to check active uploads"
            description={describeError(preview.error)}
            action={<Button onClick={() => void preview.refetch()}>Retry</Button>}
          />
        )}
        {active > 0 && (
          <Alert
            type="warning"
            showIcon
            title={active === 1 ? "This user is uploading a file" : `This user has ${active} active uploads`}
            description="This action will cancel the active uploads and remove their temporary parts."
          />
        )}
        {remove.error && !confirmationRequired && (
          <Alert type="error" showIcon title={describeError(remove.error)} />
        )}
      </Space>
    </Modal>
  );
}
