// 1.前置路由守卫
export const beforeEach = async (to, from) => {
  console.log("前置路由守卫", to, from);
  return true; // 放行 for test
};

// 2.后置路由守卫
export const afterEach = (to, from) => {
  console.log("后置路由守卫", to, from);
};
