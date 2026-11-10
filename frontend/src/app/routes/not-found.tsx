import { Button, Flex, Result } from "antd";
import { Link } from "react-router-dom";

import { paths } from "@/config/paths";

export function NotFoundRoute() {
  return (
    <Flex justify="center" align="center" style={{ minHeight: "100vh" }}>
      <main>
        <Result
          status="404"
          title="Page not found"
          extra={
            <Link to={paths.app.uploads.getHref()}>
              <Button type="primary">Go to Upload History</Button>
            </Link>
          }
        />
      </main>
    </Flex>
  );
}
