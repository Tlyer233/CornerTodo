export interface CreateTaskEntity {
  taskGroup: string
  taskContext: string
  counterValue?: number
} // 新建任务窗口除组别和任务名称外，也允许在计数组场景下额外提交本次任务对应的计数值
