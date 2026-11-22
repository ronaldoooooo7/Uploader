import { DownloadOutlined, UploadOutlined } from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import { Alert, App, Button, Flex, Modal, Upload } from "antd";
import { useState } from "react";

import { describeError } from "@/lib/api-error";

import { importTechnologyProperties } from "../api/get-technology-properties";

const MAX_CSV_BYTES = 10 * 1024 * 1024;
const SAMPLE_CSV =
  "pattern,technology,sensitivity\r\n/wp-admin/,WordPress,high\r\n/api/v1/status/buildinfo,Prometheus,\r\n";

export function ImportTechnologyDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { message } = App.useApp();
  const [file, setFile] = useState<File>();
  const [fileError, setFileError] = useState("");
  const upload = useMutation({
    mutationFn: importTechnologyProperties,
    onSuccess: ({ total, inserted, duplicates }) => {
      void message.success(
        `Processed ${total} records: ${inserted} successfully saved to the database, and ${duplicates} were duplicates.`,
      );
      onDone();
      onClose();
    },
  });

  return (
    <Modal
      open
      title="Import CSV"
      okText="Import"
      okButtonProps={{ disabled: !file }}
      confirmLoading={upload.isPending}
      closable={!upload.isPending}
      keyboard={!upload.isPending}
      mask={{ closable: !upload.isPending }}
      cancelButtonProps={{ disabled: upload.isPending }}
      onCancel={onClose}
      onOk={() => file && upload.mutate(file)}
    >
      <Flex vertical gap={8}>
        <Flex align="start" gap={8}>
          <Button
            icon={<DownloadOutlined aria-hidden />}
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(SAMPLE_CSV)}`}
            download="offline-technology-property-sample.csv"
          >
            Sample CSV
          </Button>
          <Upload
            accept=".csv,text/csv"
            maxCount={1}
            disabled={upload.isPending}
            style={{ minWidth: 0 }}
            beforeUpload={(selected) => {
              upload.reset();
              if (selected.size > MAX_CSV_BYTES) {
                setFile(undefined);
                setFileError("Choose a CSV file of 10 MB or less.");
                return Upload.LIST_IGNORE;
              }
              setFileError("");
              setFile(selected);
              return false;
            }}
            fileList={file ? [{ uid: "csv", name: file.name, size: file.size }] : []}
            onRemove={() => {
              setFile(undefined);
              upload.reset();
            }}
          >
            <Button type="primary" icon={<UploadOutlined aria-hidden />}>
              Select CSV
            </Button>
          </Upload>
        </Flex>
        <span>
          UTF-8 CSV with pattern, technology, and optional sensitivity (low, medium, or high). Missing
          sensitivity defaults to medium. Maximum file size: 10 MB.
        </span>
        {(fileError || upload.error) && (
          <Alert title={fileError || describeError(upload.error)} type="error" showIcon />
        )}
      </Flex>
    </Modal>
  );
}
