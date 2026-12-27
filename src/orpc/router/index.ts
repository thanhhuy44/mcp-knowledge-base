import { conversationRouter, messageRouter } from "./chat";
import { keyRouter } from "./key";
import { sourceRouter } from "./source";

const router = {
  source: sourceRouter,
  conversation: conversationRouter,
  message: messageRouter,
  key: keyRouter,
};

export default router;
