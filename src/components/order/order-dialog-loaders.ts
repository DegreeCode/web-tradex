import { preloadable } from "../preloadable";

export const orderResult = preloadable(() => import("./order-result-dialog").then(module => module.OrderResultDialog));
export const exitOrder = preloadable(() => import("../exit-order-dialog").then(module => module.ExitOrderDialog));
