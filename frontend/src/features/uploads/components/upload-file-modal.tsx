import { InboxOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input, InputNumber, Modal, Select, Typography, Upload } from "antd";
import { useState } from "react";

import { describeError } from "@/lib/api-error";
import { formatBytes, SEP } from "@/utils/format";

import { startUpload } from "../utils/upload-runner";

interface UploadFormValues {
  display_name?: string;
  tags?: string[];
  priority: number;
}

interface UploadFileModalProps {
  open: boolean;
  onClose: () => void;
  onStarted: () => void;
}

export function UploadFileModal({ open, onClose, onStarted }: UploadFileModalProps) {
  const [form] = Form.useForm<UploadFormValues>();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const close = () => {
    form.resetFields();
    setFile(null);
    setError("");
    onClose();
  };

  const submit = async () => {
    let values: UploadFormValues;
    try {
      values = await form.validateFields();
    } catch {
      return; // the form shows the field errors
    }
    if (!file) {
      setError("Choose a file to upload.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await startUpload(file, {
        display_name: values.display_name?.trim() ?? "",
        tags: values.tags ?? [],
        priority: values.priority,
      });
      onStarted();
      close();
    } catch (startError) {
      setError(describeError(startError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Upload a file"
      open={open}
      onCancel={close}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={close}>
          Cancel
        </Button>,
        <Button key="start" type="primary" loading={busy} onClick={() => void submit()}>
          Start upload
        </Button>,
      ]}
    >
      {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} role="alert" />}
      <Upload.Dragger
        multiple={false}
        showUploadList={false}
        beforeUpload={(picked) => {
          setFile(picked);
          setError("");
          return false; // uploaded by the engine, in parts, straight to storage
        }}
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined aria-hidden />
        </p>
        {file ? (
          <>
            <Typography.Text strong>{file.name}</Typography.Text>
            <br />
            <Typography.Text type="secondary">
              {formatBytes(file.size)}
              {SEP}click to choose another file
            </Typography.Text>
          </>
        ) : (
          <p className="ant-upload-text">Click or drag a file here</p>
        )}
      </Upload.Dragger>
      <Form form={form} layout="vertical" style={{ marginTop: 16 }} requiredMark>
        <Form.Item name="display_name" label="Name (optional)" extra="Leave empty to use the file name.">
          <Input maxLength={255} placeholder={file?.name} />
        </Form.Item>
        <Form.Item name="tags" label="Tags">
          <Select mode="tags" tokenSeparators={[","]} placeholder="Type a tag and press Enter" open={false} />
        </Form.Item>
        <Form.Item
          name="priority"
          label="Read priority (0-10, 10 is read first)"
          rules={[{ required: true, message: "Choose a priority between 0 and 10" }]}
          initialValue={1}
        >
          <InputNumber min={0} max={10} precision={0} style={{ width: "100%" }} />
        </Form.Item>
      </Form>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
        Keep this browser tab open while the file uploads. If it closes, pick the same file again with
        "Resume" in the history to continue where it stopped.
      </Typography.Paragraph>
    </Modal>
  );
}
