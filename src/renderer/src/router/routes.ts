export const AppRoutes = [//路由配置规则数组
  { path: "/", name: "主页", component: () => import("../views/MainView.vue") },
  { path: "/task-create", name: "新建任务", component: () => import("../views/TaskCreateView.vue") },
  { path: "/report", name: "报告面板", component: () => import("../views/ReportPanelView.vue") },
  { path: "/test-panel", name: "测试面板", component: () => import("../views/TestPanelView.vue") },
]
