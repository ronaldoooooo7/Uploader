import { Alert, Form, Input, InputNumber, Modal, Select } from "antd";
import { useEffect } from "react";

import { describeError } from "@/lib/api-error";
import type { Upload, UploadMeta } from "@/types/api";

import { useUpdateUpload } from "../api/update-upload";

interface EditUploadModalProps {
  upload: Upload | null;
  onClose: () => void;
}

export function EditUploadModal({ upload, onClose }: EditUploadModalProps) {
  const [form] = Form.useForm<UploadMeta>();
  const update = useUpdateUpload({ onSuccess: onClose });

  useEffect(() => {
    if (upload) {
      form.setFieldsValue({
        display_name: upload.display_name,
        tags: upload.tags,
        priority: upload.priority,
      });
      update.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when another row is opened
  }, [upload, form]);

  const save = async () => {
    if (!upload) return;
    let values: UploadMeta;
    try {
      values = await form.validateFields();
    } catch {
      return; // the form shows the field errors
    }
    update.mutate({ id: upload.id, data: { ...values, display_name: values.display_name.trim() } });
  };

  return (
    <Modal
      title="Edit file details"
      open={upload !== null}
      onCancel={onClose}
      onOk={() => void save()}
      okText="Save"
      confirmLoading={update.isPending}
      destroyOnHidden
    >
      {update.error && (
        <Alert
          type="error"
          title={describeError(update.error)}
          showIcon
          style={{ marginBottom: 16 }}
          role="alert"
        />
      )}
      <Form form={form} layout="vertical">
        <Form.Item name="display_name" label="Name" extra="Leave empty to use the file name.">
          <Input maxLength={255} />
        </Form.Item>
        <Form.Item name="tags" label="Tags">
          <Select mode="tags" tokenSeparators={[","]} open={false} />
        </Form.Item>
        <Form.Item
          name="priority"
          label="Read priority (0–10)"
          rules={[{ required: true, message: "Choose a priority between 0 and 10" }]}
        >
          <InputNumber min={0} max={10} precision={0} style={{ width: "100%" }} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
