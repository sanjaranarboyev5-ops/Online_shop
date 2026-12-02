import { createAdminHandler } from "./admin.js";
import { createCartHandler } from "./cart.js";
import { createCatalogHandler } from "./catalog.js";
import { globalErrorHandler } from "./errors.js";
import { createOrderHandler } from "./order.js";
import { createUserHandler } from "./user.js";

export function registerAllHandlers(bot, db, config) {
  bot.catch(globalErrorHandler);

  bot.use(createUserHandler(db, config));
  bot.use(createCatalogHandler(db, config));
  bot.use(createCartHandler(db));
  bot.use(createAdminHandler(db, config));
  bot.use(createOrderHandler(db, config));
}
