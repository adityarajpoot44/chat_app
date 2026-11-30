import { Timestamp } from "firebase-admin/firestore";
import type { Request, Response } from "express";
import type { ParamsDictionary } from "express-serve-static-core";
import { Chat, ChatMember } from "../models";
import {
  isFirestoreDocumentId,
  isRecord,
  isUuid,
} from "../utils/validation";

interface MessageResponse {
  messageId: string;
  senderId: string;
  text: string;
  createdAt: string | null;
  readBy: string[];
}

interface GetMessagesResponse {
  messages: MessageResponse[];
  nextCursor: string | null;
}

interface ErrorResponse {
  error: string;
}

type ApiResponse = GetMessagesResponse | ErrorResponse;

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item: unknown) => typeof item === "string")
  );
}

export async function getMessages(
  req: Request<{ chatId: string } & ParamsDictionary, ApiResponse, unknown>,
  res: Response<ApiResponse>,
): Promise<void> {
  const rawChatId = req.params.chatId;
  const rawUserId = req.query.userId;

  if (typeof rawChatId !== "string" || !isUuid(rawChatId.trim())) {
    res.status(400).json({ error: "chatId must be a valid UUID." });
    return;
  }

  if (typeof rawUserId !== "string" || !isUuid(rawUserId.trim())) {
    res.status(400).json({ error: "userId must be a valid UUID." });
    return;
  }

  const rawLimit = req.query.limit;
  let limit = 50;

  if (rawLimit !== undefined) {
    if (typeof rawLimit !== "string" || !/^\d+$/.test(rawLimit)) {
      res.status(400).json({ error: "limit must be a positive integer." });
      return;
    }

    const parsedLimit = Number(rawLimit);
    if (
      !Number.isSafeInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > 100
    ) {
      res.status(400).json({ error: "limit must be between 1 and 100." });
      return;
    }

    limit = parsedLimit;
  }

  const rawCursor = req.query.cursor;
  if (
    rawCursor !== undefined &&
    (typeof rawCursor !== "string" || !isFirestoreDocumentId(rawCursor))
  ) {
    res.status(400).json({ error: "cursor must be a valid message ID." });
    return;
  }

  const chatId = rawChatId.trim().toLowerCase();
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
    const messagesCollection = firestore
      .collection("chats")
      .doc(chatId)
      .collection("messages");
    let query = messagesCollection.orderBy("createdAt", "desc");

    if (typeof rawCursor === "string") {
      const cursorSnapshot = await messagesCollection.doc(rawCursor).get();
      const cursorData: unknown = cursorSnapshot.data();

      if (
        !cursorSnapshot.exists ||
        !isRecord(cursorData) ||
        !(cursorData.createdAt instanceof Timestamp)
      ) {
        res.status(400).json({
          error: "cursor must reference a message in this chat with createdAt.",
        });
        return;
      }

      query = query.startAfter(cursorSnapshot);
    }

    const snapshot = await query.limit(limit + 1).get();
    const hasMore = snapshot.docs.length > limit;
    const pageDescending = snapshot.docs.slice(0, limit);
    const messages = pageDescending.map((document): MessageResponse => {
      const data: unknown = document.data();

      if (
        !isRecord(data) ||
        typeof data.senderId !== "string" ||
        typeof data.text !== "string" ||
        !isStringArray(data.readBy)
      ) {
        throw new Error(`Message ${document.id} has invalid stored fields.`);
      }

      return {
        messageId: document.id,
        senderId: data.senderId,
        text: data.text,
        createdAt:
          data.createdAt instanceof Timestamp
            ? data.createdAt.toDate().toISOString()
            : null,
        readBy: data.readBy,
      };
    });

    const nextCursor =
      hasMore && pageDescending.length > 0
        ? pageDescending[pageDescending.length - 1].id
        : null;

    res.status(200).json({
      messages: messages.reverse(),
      nextCursor,
    });
  } catch (error: unknown) {
    console.error("Failed to retrieve chat messages from Firestore:", error);
    res.status(503).json({ error: "Unable to retrieve messages right now." });
  }
}
