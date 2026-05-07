type TodoDataChangeListener = (reason: string) => void | Promise<void> // 数据文件变更钩子只透出本次触发原因，保持存储层和同步层之间的接口最小

let todoDataChangeListener: TodoDataChangeListener | null = null // 主进程当前只需要一个同步监听器，避免存储层继续感知更复杂的订阅管理

export const registerTodoDataChangeListener = (listener: TodoDataChangeListener) => {
  todoDataChangeListener = listener // 应用启动后由主进程同步服务注册唯一监听器，后续所有写盘动作都复用这一份回调
} // 数据文件变更监听注册单独收口，避免多个模块各自直接持有同步服务实例产生耦合

export const notifyTodoDataChanged = (reason: string) => {
  console.log('[todo-data-change] 检测到数据文件变更, 原因:', reason) // 每次写盘后都先打印触发原因，便于用户在控制台核对这次自动同步为什么被触发
  if (!todoDataChangeListener) return // 当前还没有注册同步监听器时直接跳过，避免存储层在应用早期初始化阶段抛出空调用异常
  void todoDataChangeListener(reason) // 存储层只负责异步通知，不等待外层同步执行完成，避免把正常写盘链路阻塞在网络操作上
} // 数据文件变更统一从这里往外广播，保证 TodoStorage 和 TaskGroupStorage 触发口径一致
