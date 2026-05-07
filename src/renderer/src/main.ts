import { createApp } from 'vue'
import App from './App.vue'

const app = createApp(App);

// 路由
import router from './router'
app.use(router);

// 2.使用pinia状态管理
import { createPinia } from 'pinia'
import piniaPluginPersistence from 'pinia-plugin-persistedstate'
const store = createPinia()
store.use(piniaPluginPersistence) // 注册数据持久化插件
app.use(store);

app.mount("#app");

