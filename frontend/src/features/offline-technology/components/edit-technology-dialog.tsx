import { useMutation } from "@tanstack/react-query";
import { Alert, App, AutoComplete, Form, Input, Modal, Radio } from "antd";

import { describeError } from "@/lib/api-error";

import {
  saveTechnologyProperty,
  useTechnologySuggestions,
  type PropertyFields,
  type TechnologyProperty,
} from "../api/get-technology-properties";
import { sensitivityOptions } from "../utils/sensitivity";

export function EditTechnologyDialog({
  property,
  onClose,
  onDone,
}: {
  property?: TechnologyProperty;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form] = Form.useForm<PropertyFields>();
  const pattern = useTechnologySuggestions("pattern", Form.useWatch("pattern", form) ?? "");
  const technology = useTechnologySuggestions("technology", Form.useWatch("technology", form) ?? "");
  const { message } = App.useApp();
  const save = useMutation({
    mutationFn: (fields: PropertyFields) => saveTechnologyProperty(fields, property?.id),
    onSuccess: () => {
      void message.success(property ? "Property updated" : "Property added");
      onDone();
      onClose();
    },
  });

  return (
    <Modal
      open
      title={property ? "Edit property" : "Add property"}
      okText="Save"
      confirmLoading={save.isPending}
      closable={!save.isPending}
      keyboard={!save.isPending}
      mask={{ closable: !save.isPending }}
      cancelButtonProps={{ disabled: save.isPending }}
      onCancel={onClose}
      onOk={() => form.submit()}
    >
      {save.error && (
        <Alert title={describeError(save.error)} type="error" showIcon style={{ marginBottom: 16 }} />
      )}
      <Form
        form={form}
        layout="vertical"
        initialValues={property ?? { sensitivity: "medium" }}
        disabled={save.isPending}
        onFinish={(fields) => save.mutate(fields)}
      >
        <Form.Item
          name="pattern"
          label="Path pattern"
          rules={[{ required: true, whitespace: true, max: 512 }]}
        >
          <AutoComplete filterOption={false} options={pattern.data?.map((value) => ({ value }))}>
            <Input placeholder="/wp-admin/" maxLength={512} />
          </AutoComplete>
        </Form.Item>
        <Form.Item
          name="technology"
          label="Technology"
          rules={[{ required: true, whitespace: true, max: 128 }]}
        >
          <AutoComplete filterOption={false} options={technology.data?.map((value) => ({ value }))}>
            <Input placeholder="WordPress" maxLength={128} />
          </AutoComplete>
        </Form.Item>
        <Form.Item name="sensitivity" label="Sensitivity" rules={[{ required: true }]}>
          <Radio.Group aria-label="Sensitivity" options={sensitivityOptions} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
