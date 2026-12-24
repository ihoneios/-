import type { ReactNode } from "react";
import { App as AntdApp, ConfigProvider, type ThemeConfig } from "antd";
import zhCN from "antd/locale/zh_CN";
import type { MessageInstance } from "antd/es/message/interface";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";

dayjs.locale("zh-cn");

/**
 * 后台主题（UI/UX §1.3.3 / §3.2）：Ant Design 蓝 #1677ff（后台不混用前台星紫），6px 圆角。
 * 与前台「星紫 + 樱粉」暖调卡片区分；令牌与 prototype/admin.html 的后台令牌一一对应。
 */
export const adminTheme: ThemeConfig = {
  token: {
    colorPrimary: "#1677ff",
    colorInfo: "#1677ff",
    colorSuccess: "#52c41a",
    colorWarning: "#faad14",
    colorError: "#ff4d4f",
    colorLink: "#1677ff",
    colorBgLayout: "#f5f5f5",
    colorBorder: "#d9d9d9",
    colorBorderSecondary: "#f0f0f0",
    colorText: "rgba(0,0,0,.88)",
    colorTextSecondary: "rgba(0,0,0,.65)",
    colorTextTertiary: "rgba(0,0,0,.45)",
    colorTextQuaternary: "rgba(0,0,0,.25)",
    borderRadius: 6,
    borderRadiusLG: 8,
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif',
    fontSize: 14,
  },
  components: {
    Layout: {
      headerBg: "#ffffff",
      headerHeight: 56,
      headerPadding: "0 20px",
      siderBg: "#001529",
      bodyBg: "#f5f5f5",
    },
    Menu: {
      darkItemBg: "#001529",
      darkSubMenuItemBg: "#001529",
      darkItemColor: "rgba(255,255,255,.65)",
      darkItemHoverColor: "#ffffff",
      darkItemHoverBg: "rgba(255,255,255,.08)",
      darkItemSelectedColor: "#ffffff",
      darkItemSelectedBg: "#1677ff",
      itemHeight: 40,
      itemBorderRadius: 6,
      itemMarginInline: 0,
      itemMarginBlock: 4,
      groupTitleColor: "rgba(255,255,255,.35)",
      groupTitleFontSize: 11,
    },
    Card: {
      paddingLG: 18,
      headerFontSize: 15,
    },
    Table: {
      headerBg: "#fafafa",
      headerColor: "rgba(0,0,0,.65)",
      cellPaddingBlock: 10,
      cellPaddingInline: 12,
    },
    Tabs: {
      titleFontSize: 14,
    },
    Button: {
      controlHeight: 32,
      fontWeight: 400,
    },
    Modal: {
      titleFontSize: 16,
    },
  },
};

let messageApi: MessageInstance | null = null;

/** 后台全局反馈（在 AdminRoot 内的 AntDesign App 上下文里取 message 实例，弹窗打开时同样可见） */
export const adminMsg = {
  success: (content: string) => {
    void messageApi?.success(content);
  },
  error: (content: string) => {
    void messageApi?.error(content);
  },
  info: (content: string) => {
    void messageApi?.info(content);
  },
  warning: (content: string) => {
    void messageApi?.warning(content);
  },
};

function MessageBridge() {
  const { message } = AntdApp.useApp();
  messageApi = message;
  return null;
}

/** 后台根容器：ConfigProvider（zhCN + 主题）+ AntD App（message/modal 上下文）+ .admin-root 样式隔离 */
export function AdminRoot({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider locale={zhCN} theme={adminTheme}>
      <AntdApp>
        <MessageBridge />
        <div className="admin-root">{children}</div>
      </AntdApp>
    </ConfigProvider>
  );
}
