import { Router } from "express";
import { getUserChats } from "../controllers/getUserChatsController";

const userRoutes = Router();

userRoutes.get("/:userId/chats", getUserChats);

export default userRoutes;
