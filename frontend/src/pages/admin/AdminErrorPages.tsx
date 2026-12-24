import { useNavigate } from "react-router-dom";
import { Button, Card, Result } from "antd";

export function AdminForbiddenPage() {
  const navigate = useNavigate();
  return (
    <Card className="adm-card">
      <Result
        status="403"
        title="当前账号无权访问该页面"
        subTitle="该功能仅超级管理员可用，如需访问请联系超级管理员调整权限。"
        extra={
          <Button type="primary" onClick={() => navigate("/admin/dashboard")}>
            返回数据看板
          </Button>
        }
      />
    </Card>
  );
}

export function AdminNotFoundPage() {
  const navigate = useNavigate();
  return (
    <Card className="adm-card">
      <Result
        status="404"
        title="页面不存在"
        subTitle="你访问的后台页面不存在或已被移除，请从左侧菜单重新选择。"
        extra={
          <Button type="primary" onClick={() => navigate("/admin/dashboard")}>
            返回数据看板
          </Button>
        }
      />
    </Card>
  );
}
