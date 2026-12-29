This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

## AI 路线免费搜索

打开 `/ai-route`，在「AI 房源助手」输入地区、楼盘、预算、房数、Fully / Partial 或车站需求。附近地点搜索使用 OpenStreetMap，覆盖巴生谷一带。楼盘坐标沿用 AI 路线中保存在当前浏览器的定位。

搜索采用本地规则解析，无需付费模型。未配置路线服务时只显示直线距离候选，可通过 Google Maps 步行链接核实。步行时间不能从直线距离可靠推算。

### 可选的本地 AI 解析

安装 [Ollama](https://ollama.com/)，下载支持的本地模型，例如运行 `ollama pull gemma4:e2b`。在运行 CRM 的同一台电脑启动 Ollama，并在 CRM 的本地环境变量设置 `OLLAMA_MODEL=gemma4:e2b`，然后重启 CRM。页面会标明使用本地 AI 还是基础解析。

模型需要电脑的内存和储存空间。部署在 Vercel 等云端时，云端无法直接访问你电脑上的 localhost；未配置模型时系统继续使用基础解析。模型输出可能理解错误，请核对页面显示的条件。

如需在页面计算步行时间，可申请 [HeiGIT openrouteservice 免费额度](https://openrouteservice.org/plans/)，在本地环境变量或部署平台设置 `ORS_API_KEY` 后重启。点击「用 HeiGIT 计算步行时间」会发送候选楼盘及目标地点坐标，最多检查前 20 条。免费额度及服务可用性以提供方为准。地图缺少的行人通道仍需现场核实。

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
