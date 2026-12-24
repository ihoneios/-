import { useNavigate } from "react-router-dom";
import { AlertCircle } from "lucide-react";

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div className="container">
      <div className="empty" style={{ marginTop: 40 }}>
        <div className="e-ico">
          <AlertCircle size={34} />
        </div>
        <b>页面不存在</b>
        <p>可能是链接有误，或内容已下架</p>
        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/")}>
            回首页
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/products")}>
            去逛逛
          </button>
        </div>
      </div>
    </div>
  );
}
