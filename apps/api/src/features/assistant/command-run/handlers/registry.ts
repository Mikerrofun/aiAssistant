import type { ActionHandler, SupportedActionIntent } from "../model/types";
import { taskCreateHandler } from "./task-create";

export const ACTION_HANDLERS: Record<SupportedActionIntent, ActionHandler<any, any>> = {
  "task.create": taskCreateHandler,
};
