import { FieldValue } from "firebase-admin/firestore";
import type { Request, Response } from "express";
import type { ParamsDictionary } from "express-serve-static-core";
import { Chat, ChatMember } from "../models";
import { isRecord, isUuid } from "../utils/validation";

interface SendMessageResponse {
  messageId: string;
  chatId: string;
  senderId: string;
  text: string;
  createdAt: string;
  readBy: string[];
}

interface ErrorResponse {
  error: string;
}

type ApiResponse = SendMessageResponse | ErrorResponse;

export async function sendMessage(
  req: Request<{ chatId: string } & ParamsDictionary, ApiResponse, unknown>,
  res: Response<ApiResponse>,
): Promise<void> {
  const rawChatId = req.params.chatId;

  if (typeof rawChatId !== "string" || !isUuid(rawChatId.trim())) {
    res.status(400).json({ error: "chatId must be a valid UUID." });
    return;
  }

  if (!isRecord(req.body)) {
    res.status(400).json({ error: "Request body must be a JSON object." });
    return;
  }

  const rawSenderId = req.body.senderId;
  const text = req.body.text;

  if (typeof rawSenderId !== "string" || !isUuid(rawSenderId.trim())) {
    res.status(400).json({ error: "senderId must be a valid UUID." });
    return;
  }

  if (typeof text !== "string" || text.trim().length === 0) {
    res.status(400).json({ error: "text must not be empty." });
    return;
  }

  const chatId = rawChatId.trim().toLowerCase();
  const senderId = rawSenderId.trim().toLowerCase();

  try {
    const chat = await Chat.findByPk(chatId, { attributes: ["id"] });
    if (!chat) {
      res.status(404).json({ error: "Chat not found." });
      return;
    }

    const membership = await ChatMember.findOne({
      attributes: ["id"],
      where: { chatId, userId: senderId },
    });
    if (!membership) {
      res.status(403).json({ error: "Sender is not a member of this chat." });
      return;
    }
  } catch (error: unknown) {
    console.error("Failed to verify chat membership:", error);
    res.status(500).json({ error: "Unable to verify chat membership." });
    return;
  }

  try {
    const { firestore } = await import("../config/firebase");
    const messageRef = firestore
      .collection("chats")
      .doc(chatId)
      .collection("messages")
      .doc();
    const readBy: string[] = [];

    const writeResult = await messageRef.set({
      senderId,
      text,
      createdAt: FieldValue.serverTimestamp(),
      readBy,
    });

    res.status(201).json({
      messageId: messageRef.id,
      chatId,
      senderId,
      text,
      createdAt: writeResult.writeTime.toDate().toISOString(),
      readBy,
    });
  } catch (error: unknown) {
    console.error("Failed to store chat message in Firestore:", error);
    res.status(503).json({ error: "Unable to store message right now." });
  }
}
