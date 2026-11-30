import { FieldValue } from "firebase-admin/firestore";
import type { Request, Response } from "express";
import type { ParamsDictionary } from "express-serve-static-core";
import { Chat, ChatMember } from "../models";
import {
  isFirestoreDocumentId,
  isRecord,
  isUuid,
} from "../utils/validation";

interface SuccessResponse {
  message: string;
  chatId: string;
  messageId: string;
  userId: string;
}

interface ErrorResponse {
  error: string;
}

type ApiResponse = SuccessResponse | ErrorResponse;

type ReceiptResult =
  | { kind: "not_found" }
  | { kind: "sender" }
  | { kind: "invalid_message" }
  | { kind: "marked" };

export async function markMessageAsRead(
  req: Request<
    { chatId: string; messageId: string } & ParamsDictionary,
    ApiResponse,
    unknown
  >,
  res: Response<ApiResponse>,
): Promise<void> {
  const rawChatId = req.params.chatId;
  const rawMessageId = req.params.messageId;

  if (typeof rawChatId !== "string" || !isUuid(rawChatId.trim())) {
    res.status(400).json({ error: "chatId must be a valid UUID." });
    return;
  }

  if (
    typeof rawMessageId !== "string" ||
    !isFirestoreDocumentId(rawMessageId)
  ) {
    res.status(400).json({ error: "messageId must be a valid Firestore document ID." });
    return;
  }

  if (!isRecord(req.body)) {
    res.status(400).json({ error: "Request body must be a JSON object." });
    return;
  }

  const rawUserId = req.body.userId;
  if (typeof rawUserId !== "string" || !isUuid(rawUserId.trim())) {
    res.status(400).json({ error: "userId must be a valid UUID." });
    return;
  }

  const chatId = rawChatId.trim().toLowerCase();
  const messageId = rawMessageId;
  const userId = rawUserId.trim().toLowerCase();

  try {
    const chat = await Chat.findByPk(chatId, { attributes: ["id"] });
    if (!chat) {
      res.status(404).json({ error: "Chat not found." });
      return;
    }

    const membership = await ChatMember.findOne({
      attributes: ["id"],
      where: { chatId, userId },
    });
    if (!membership) {
      res.status(403).json({ error: "User is not a member of this chat." });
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
      .doc(messageId);

    const result = await firestore.runTransaction(
      async (transaction): Promise<ReceiptResult> => {
        const messageSnapshot = await transaction.get(messageRef);
        if (!messageSnapshot.exists) {
          return { kind: "not_found" };
        }

        const messageData: unknown = messageSnapshot.data();
        if (
          !isRecord(messageData) ||
          typeof messageData.senderId !== "string" ||
          !isUuid(messageData.senderId.toLowerCase())
        ) {
          return { kind: "invalid_message" };
        }

        if (messageData.senderId.toLowerCase() === userId) {
          return { kind: "sender" };
        }

        transaction.update(messageRef, {
          readBy: FieldValue.arrayUnion(userId),
        });

        return { kind: "marked" };
      },
    );

    if (result.kind === "not_found") {
      res.status(404).json({ error: "Message not found." });
      return;
    }

    if (result.kind === "sender") {
      res.status(403).json({ error: "A sender cannot mark their own message as read." });
      return;
    }

    if (result.kind === "invalid_message") {
      res.status(500).json({ error: "Stored message data is invalid." });
      return;
    }

    res.status(200).json({
      message: "Message marked as read.",
      chatId,
      messageId,
      userId,
    });
  } catch (error: unknown) {
    console.error("Failed to mark chat message as read:", error);
    res.status(503).json({ error: "Unable to update message read status right now." });
  }
}
