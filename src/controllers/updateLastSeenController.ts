import { FieldValue, Timestamp } from "firebase-admin/firestore";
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
  userId: string;
  lastSeenMessageId: string;
}

interface ErrorResponse {
  error: string;
}

type ApiResponse = SuccessResponse | ErrorResponse;

type LastSeenResult =
  | { kind: "message_not_found" }
  | { kind: "invalid_message" }
  | { kind: "invalid_last_seen" }
  | { kind: "older_message" }
  | { kind: "updated" };

function isOlderTimestamp(candidate: Timestamp, current: Timestamp): boolean {
  return (
    candidate.seconds < current.seconds ||
    (candidate.seconds === current.seconds &&
      candidate.nanoseconds < current.nanoseconds)
  );
}

export async function updateLastSeen(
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

  const rawUserId = req.body.userId;
  const rawMessageId = req.body.messageId;

  if (typeof rawUserId !== "string" || !isUuid(rawUserId.trim())) {
    res.status(400).json({ error: "userId must be a valid UUID." });
    return;
  }

  if (
    typeof rawMessageId !== "string" ||
    !isFirestoreDocumentId(rawMessageId)
  ) {
    res.status(400).json({ error: "messageId must be a valid Firestore document ID." });
    return;
  }

  const chatId = rawChatId.trim().toLowerCase();
  const userId = rawUserId.trim().toLowerCase();
  const messageId = rawMessageId;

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
    const messageRef = messagesCollection.doc(messageId);
    const lastSeenRef = firestore
      .collection("chats")
      .doc(chatId)
      .collection("lastSeen")
      .doc(userId);

    const result = await firestore.runTransaction(
      async (transaction): Promise<LastSeenResult> => {
        const messageSnapshot = await transaction.get(messageRef);
        if (!messageSnapshot.exists) {
          return { kind: "message_not_found" };
        }

        const messageData: unknown = messageSnapshot.data();
        if (
          !isRecord(messageData) ||
          !(messageData.createdAt instanceof Timestamp)
        ) {
          return { kind: "invalid_message" };
        }

        const lastSeenSnapshot = await transaction.get(lastSeenRef);
        if (lastSeenSnapshot.exists) {
          const lastSeenData: unknown = lastSeenSnapshot.data();
          if (
            !isRecord(lastSeenData) ||
            lastSeenData.userId !== userId ||
            typeof lastSeenData.lastSeenMessageId !== "string" ||
            !isFirestoreDocumentId(lastSeenData.lastSeenMessageId)
          ) {
            return { kind: "invalid_last_seen" };
          }

          if (lastSeenData.lastSeenMessageId !== messageId) {
            const previousMessageSnapshot = await transaction.get(
              messagesCollection.doc(lastSeenData.lastSeenMessageId),
            );
            const previousMessageData: unknown =
              previousMessageSnapshot.data();

            if (
              !previousMessageSnapshot.exists ||
              !isRecord(previousMessageData) ||
              !(previousMessageData.createdAt instanceof Timestamp)
            ) {
              return { kind: "invalid_last_seen" };
            }

            if (
              isOlderTimestamp(
                messageData.createdAt,
                previousMessageData.createdAt,
              )
            ) {
              return { kind: "older_message" };
            }
          }
        }

        transaction.set(lastSeenRef, {
          userId,
          lastSeenMessageId: messageId,
          updatedAt: FieldValue.serverTimestamp(),
        });

        return { kind: "updated" };
      },
    );

    if (result.kind === "message_not_found") {
      res.status(404).json({ error: "Message not found in this chat." });
      return;
    }

    if (result.kind === "invalid_message") {
      res.status(400).json({
        error: "Message does not have a valid createdAt timestamp.",
      });
      return;
    }

    if (result.kind === "invalid_last_seen") {
      res.status(500).json({
        error: "Existing last-seen data cannot be validated.",
      });
      return;
    }

    if (result.kind === "older_message") {
      res.status(409).json({
        error: "Last-seen cannot move backwards to an older message.",
      });
      return;
    }

    res.status(200).json({
      message: "Last-seen updated.",
      chatId,
      userId,
      lastSeenMessageId: messageId,
    });
  } catch (error: unknown) {
    console.error("Failed to update last-seen data in Firestore:", error);
    res.status(503).json({ error: "Unable to update last-seen right now." });
  }
}
