import { useEffect, useState } from "react";
import { Alert, Form, Input, InputNumber, Modal, Select } from "antd";
import { api, describeError } from "../api/client";
import type { Upload } from "../api/types";

interface Values {
  display_name: string;
  tags: string[];
  priority: number;
}

export default function EditModal({ upload, onClose, onSaved }: { upload: Upload | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (upload) {
      form.setFieldsValue({ display_name: upload.display_name, tags: upload.tags, priority: upload.priority });
      setError("");
    }
  }, [upload, form]);

  const save = async () => {
    if (!upload) return;
    let values: Values;
    try {
      values = await form.validateFields();
    } catch {
      return; // the form shows the field errors
    }
    setBusy(true);
    try {
      await api.updateUpload(upload.id, { ...values, display_name: values.display_name.trim() });
      onSaved();
      onClose();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Edit file details" open={upload !== null} onCancel={onClose} onOk={save} okText="Save" confirmLoading={busy} destroyOnHidden>
      {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical">
        <Form.Item name="display_name" label="Name" extra="Leave empty to use the file name.">
          <Input maxLength={255} />
        </Form.Item>
        <Form.Item name="tags" label="Tags">
          <Select mode="tags" tokenSeparators={[","]} open={false} />
        </Form.Item>
        <Form.Item name="priority" label="Read priority (0–10)" rules={[{ required: true, message: "Choose a priority between 0 and 10" }]}>
          <InputNumber min={0} max={10} precision={0} style={{ width: "100%" }} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
