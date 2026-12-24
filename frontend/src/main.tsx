import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "antd/dist/reset.css";
import "@/index.css";
import "@/styles/storefront.css";
import "@/styles/admin.css";
// 注册前台 / 后台两套登录态提供者（模块加载即注册）
import "@/stores/auth";
import "@/stores/adminAuth";
import { AppProviders } from "@/app/providers";

const container = document.getElementById("root");
if (!container) {
  throw new Error("未找到根节点 #root");
}

createRoot(container).render(
  <StrictMode>
    <AppProviders />
  </StrictMode>,
);
