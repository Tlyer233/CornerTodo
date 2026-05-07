import { defineStore } from 'pinia'

export const testStore = defineStore('userId', {
  state: () => {
    return {
      counter: 100
    }
  },
  getters: {},
  actions: {},
  persist: { // pinia的插件--数据持久化存储
    storage: localStorage
    // paths: ['name', 'token']  // 不写就是全部存储; 写的话就是只持久化指定字段
  }
})
