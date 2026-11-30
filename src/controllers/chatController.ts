import type { Request, Response } from "express";
import type { ParamsDictionary } from "express-serve-static-core";
import { Op, Transaction } from "sequelize";
import { sequelize } from "../config/database";
import { Chat, ChatMember, User } from "../models";
import { isRecord, isUuid } from "../utils/validation";

interface ChatResponse {
  chatId: string;
  message: string;
}

interface ErrorResponse {
  error: string;
}

type ApiResponse = ChatResponse | ErrorResponse;

type CreateChatResult =
  | { kind: "not_found" }
  | { kind: "existing"; chatId: string }
  | { kind: "created"; chatId: string };

export async function createChat(
  req: Request<ParamsDictionary, ApiResponse, unknown>,
  res: Response<ApiResponse>,
): Promise<void> {
  if (!isRecord(req.body)) {
    res.status(400).json({ error: "Request body must be a JSON object." });
    return;
  }

  const rawUserAId = req.body.userAId;
  const rawUserBId = req.body.userBId;

  if (
    typeof rawUserAId !== "string" ||
    typeof rawUserBId !== "string" ||
    rawUserAId.trim() === "" ||
    rawUserBId.trim() === ""
  ) {
    res.status(400).json({ error: "Both userAId and userBId are required." });
    return;
  }

  const userAId = rawUserAId.trim().toLowerCase();
  const userBId = rawUserBId.trim().toLowerCase();

  if (!isUuid(userAId) || !isUuid(userBId)) {
    res.status(400).json({ error: "Both user IDs must be valid UUIDs." });
    return;
  }

  if (userAId === userBId) {
    res.status(400).json({ error: "A user cannot chat with themselves." });
    return;
  }

  const userIds = [userAId, userBId].sort();
  const pairKey = userIds.join(":");

  try {
    const result = await sequelize.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction): Promise<CreateChatResult> => {
        await sequelize.query(
          "SELECT pg_advisory_xact_lock(hashtextextended(:pairKey, 0::bigint))",
          {
            replacements: { pairKey },
            transaction,
          },
        );

        const users = await User.findAll({
          attributes: ["id"],
          where: { id: { [Op.in]: userIds } },
          transaction,
        });

        if (users.length !== 2) {
          return { kind: "not_found" };
        }

        const memberships = await ChatMember.findAll({
          attributes: ["chatId", "userId"],
          where: { userId: { [Op.in]: userIds } },
          include: [
            {
              model: Chat,
              as: "chat",
              attributes: [],
              required: true,
              where: { type: "ONE_TO_ONE" },
            },
          ],
          transaction,
        });

        const membersByChat = new Map<string, Set<string>>();
        for (const membership of memberships) {
          const members = membersByChat.get(membership.chatId) ?? new Set<string>();
          members.add(membership.userId.toLowerCase());
          membersByChat.set(membership.chatId, members);
        }

        const existingChat = [...membersByChat].find(([, members]) =>
          userIds.every((userId) => members.has(userId)),
        );

        if (existingChat) {
          return { kind: "existing", chatId: existingChat[0] };
        }

        const chat = await Chat.create(
          { type: "ONE_TO_ONE" },
          { transaction },
        );

        await ChatMember.bulkCreate(
          userIds.map((userId) => ({ userId, chatId: chat.id })),
          { transaction },
        );

        return { kind: "created", chatId: chat.id };
      },
    );

    if (result.kind === "not_found") {
      res.status(404).json({ error: "One or both users were not found." });
      return;
    }

    if (result.kind === "existing") {
      res.status(200).json({
        chatId: result.chatId,
        message: "One-to-one chat already exists.",
      });
      return;
    }

    res.status(201).json({
      chatId: result.chatId,
      message: "One-to-one chat created.",
    });
  } catch (error: unknown) {
    console.error("Failed to create one-to-one chat:", error);
    res.status(500).json({ error: "Unable to create one-to-one chat." });
  }
}
