import { InboxOutlined } from "@ant-design/icons";
import { Alert, Button, Form, Input, InputNumber, Modal, Select, Typography, Upload } from "antd";
import { useEffect, useRef, useState } from "react";

import { describeError } from "@/lib/api-error";
import { formatBytes, SEP } from "@/utils/format";

import { useUploadConfig } from "../api/get-upload-config";
import { fileSha256 } from "../utils/file-sha256";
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
  const [phase, setPhase] = useState<"hashing" | "starting" | null>(null);
  const hashJob = useRef<AbortController | null>(null);
  const config = useUploadConfig(open);
  const configReady = config.isSuccess && !config.isFetching;
  const extensions = config.data?.allowed_extensions;
  const duplicateHashChecker = config.data?.duplicate_hash_checker ?? true;
  const accept = extensions?.map((ext) => `.${ext}`).join(",");

  useEffect(() => () => hashJob.current?.abort(), []);

  const close = () => {
    form.resetFields();
    setFile(null);
    setError("");
    onClose();
  };

  const cancel = () => {
    if (phase === "starting") return;
    hashJob.current?.abort();
    close();
  };

  const submit = async () => {
    if (!configReady || hashJob.current) return;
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
    if (hashJob.current) return;
    const job = new AbortController();
    hashJob.current = job;
    setError("");
    try {
      let sha256: string | undefined;
      if (duplicateHashChecker) {
        setPhase("hashing");
        sha256 = await fileSha256(file, job.signal);
        job.signal.throwIfAborted();
      }
      setPhase("starting");
      await startUpload(
        file,
        {
          display_name: values.display_name?.trim() ?? "",
          tags: values.tags ?? [],
          priority: values.priority,
        },
        sha256,
      );
      onStarted();
      close();
    } catch (startError) {
      if (!job.signal.aborted) setError(describeError(startError));
    } finally {
      hashJob.current = null;
      setPhase(null);
    }
  };

  return (
    <Modal
      title="Upload a file"
      open={open}
      onCancel={cancel}
      closable={phase !== "starting"}
      destroyOnHidden
      footer={[
        <Button key="cancel" disabled={phase === "starting"} onClick={cancel}>
          Cancel
        </Button>,
        <Button
          key="start"
          type="primary"
          disabled={!configReady}
          loading={phase !== null}
          onClick={() => void submit()}
        >
          {phase === "hashing" ? "Checking for duplicates..." : "Start upload"}
        </Button>,
      ]}
    >
      {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} role="alert" />}
      {config.isError && (
        <Alert
          type="error"
          title="Could not load the allowed file types."
          action={<Button onClick={() => void config.refetch()}>Retry</Button>}
          showIcon
          style={{ marginBottom: 16 }}
        />
      )}
      <Upload.Dragger
        accept={accept}
        disabled={!configReady || phase !== null}
        multiple={false}
        showUploadList={false}
        beforeUpload={(picked) => {
          const dot = picked.name.lastIndexOf(".");
          const extension = dot === -1 ? "" : picked.name.slice(dot + 1).toLowerCase();
          if (extensions && !extensions.includes(extension)) {
            setFile(null);
            setError(`This file type is not allowed. Choose a file ending in ${accept}.`);
            return Upload.LIST_IGNORE;
          }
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
          <p className="ant-upload-text">
            {config.isFetching ? "Loading allowed file types..." : "Click or drag a file here"}
          </p>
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
