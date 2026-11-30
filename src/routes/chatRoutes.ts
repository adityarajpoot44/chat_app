import { Router } from "express";
import { createChat } from "../controllers/chatController";
import { getMessages } from "../controllers/getMessagesController";
import { markMessageAsRead } from "../controllers/markMessageAsReadController";
import { sendMessage } from "../controllers/sendMessageController";
import { updateLastSeen } from "../controllers/updateLastSeenController";

const chatRoutes = Router();

chatRoutes.post("/create", createChat);
chatRoutes.post("/:chatId/message/send", sendMessage);
chatRoutes.post("/:chatId/message/:messageId/read", markMessageAsRead);
chatRoutes.post("/:chatId/lastseen", updateLastSeen);
chatRoutes.get("/:chatId/messages", getMessages);

export default chatRoutes;
