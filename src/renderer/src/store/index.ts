import { defineStore } from 'pinia'
import { testStore } from './testStore'

// index.ts相当于目录, 方便后续管理多个store
export const useStore = defineStore('storeId', {
  state: () => {
    return {
      test: testStore(), // 测试桶
      // ...后续还有什么桶, 都放这里
    }
  },
  getters: {},
  actions: {}
})
