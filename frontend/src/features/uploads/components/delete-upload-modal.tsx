import { Alert, Modal, Typography } from "antd";
import { useEffect } from "react";

import { describeError } from "@/lib/api-error";
import type { Upload } from "@/types/api";

import { useDeleteUpload } from "../api/delete-upload";

interface DeleteUploadModalProps {
  upload: Upload | null;
  onClose: () => void;
  onDeleted?: () => void;
}

export function DeleteUploadModal({ upload, onClose, onDeleted }: DeleteUploadModalProps) {
  const remove = useDeleteUpload({
    onSuccess: () => {
      onDeleted?.();
      onClose();
    },
  });

  useEffect(() => {
    if (upload) {
      remove.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when another row is opened
  }, [upload]);

  return (
    <Modal
      title="Delete unfinished upload"
      open={upload !== null}
      onCancel={onClose}
      onOk={() => upload && remove.mutate(upload.id)}
      okText="Delete"
      okButtonProps={{ danger: true }}
      confirmLoading={remove.isPending}
      closable={!remove.isPending}
      keyboard={!remove.isPending}
      mask={{ closable: !remove.isPending }}
      cancelButtonProps={{ disabled: remove.isPending }}
      destroyOnHidden
    >
      {remove.error && (
        <Alert
          type="error"
          title={describeError(remove.error)}
          showIcon
          style={{ marginBottom: 16 }}
          role="alert"
        />
      )}
      <Typography.Paragraph style={{ marginBottom: 0 }}>
        Abort the upload and permanently delete <strong>{upload?.display_name}</strong>? Any uploaded parts
        will be discarded.
      </Typography.Paragraph>
    </Modal>
  );
}
