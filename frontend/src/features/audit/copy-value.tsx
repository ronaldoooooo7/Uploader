import { CopyOutlined } from "@ant-design/icons";
import { App, Button, Space, Typography } from "antd";

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const active = document.activeElement;
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      textarea.remove();
      if (active instanceof HTMLElement) active.focus();
    }
  }
}

export function CopyValue({
  label,
  value,
  showValue = true,
}: {
  label: string;
  value: string;
  showValue?: boolean;
}) {
  const { message } = App.useApp();
  return (
    <Space size={4}>
      {showValue && <Typography.Text code>{value}</Typography.Text>}
      <Button
        type="text"
        size="small"
        aria-label={"Copy " + label.toLowerCase()}
        icon={<CopyOutlined />}
        onClick={async () => {
          if (await copy(value)) message.success(label + " copied to clipboard.", 4.2);
          else message.error("Copy blocked by sandbox.", 4.2);
        }}
      />
    </Space>
  );
}
