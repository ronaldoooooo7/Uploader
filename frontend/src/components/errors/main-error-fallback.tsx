import { Button, Flex, Result } from "antd";

export function MainErrorFallback({ onReset }: { onReset: () => void }) {
  return (
    <Flex justify="center" align="center" style={{ minHeight: "60vh" }} role="alert">
      <Result
        status="error"
        title="Something went wrong"
        subTitle="This part of the page could not be shown."
        extra={
          <Button type="primary" onClick={onReset}>
            Try again
          </Button>
        }
      />
    </Flex>
  );
}
