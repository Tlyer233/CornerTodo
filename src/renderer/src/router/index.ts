import { createRouter, createWebHashHistory } from "vue-router";
import { AppRoutes } from './routes'
import { beforeEach, afterEach } from './guards'

const router = createRouter({
  history: createWebHashHistory(),//hash模式
  routes: AppRoutes, // 路由表
});

//注册路由守卫
router.beforeEach(beforeEach);
router.afterEach(afterEach);


export default router;
