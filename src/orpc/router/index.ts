import { conversationRouter, messageRouter } from "./chat";
import { sourceRouter } from "./source";

const router = {
  source: sourceRouter,
  conversation: conversationRouter,
  message: messageRouter,
};

export default router;
