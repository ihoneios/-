/** @type {import('tailwindcss').Config} */
// 令牌与 UI/UX 规范 §1.3.2 保持一致；前台组件样式主要见 src/styles/storefront.css（.sf 作用域）
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      screens: {
        xs: "380px",
        nav: "860px",
      },
      colors: {
        brand: { DEFAULT: "#6C5CE7", hover: "#5A49D6", deep: "#5A49D6", soft: "#EFECFF" },
        accent: { DEFAULT: "#FF5C93", soft: "#FFF0F5" },
        ink: { DEFAULT: "#1D1B2E", muted: "#6F6B85" },
        page: "#F6F5FC",
        line: "#E8E6F2",
        success: "#16A34A",
        warning: "#F59E0B",
        danger: "#E5484D",
      },
      borderRadius: {
        card: "18px",
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "PingFang SC",
          "HarmonyOS Sans SC",
          "Microsoft YaHei",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
      },
      boxShadow: {
        soft: "0 4px 16px rgba(76, 60, 160, 0.08)",
      },
    },
  },
  plugins: [],
};
