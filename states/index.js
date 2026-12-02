export { ORDER_STATES } from "./order.js";
export { ADMIN_STATES } from "./admin.js";

export function createInitialSession() {
  return {
    step: null,
    data: {},
  };
}

export function clearSessionState(ctx) {
  ctx.session.step = null;
  ctx.session.data = {};
}
