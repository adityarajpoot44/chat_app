import type { Request, Response } from "express";
import type { ParamsDictionary } from "express-serve-static-core";
import { Chat, ChatMember, User } from "../models";
import type { ChatType } from "../models/Chat";
import { isRecord, isUuid } from "../utils/validation";

interface UserChatResponse {
  chatId: string;
  type: ChatType;
  memberIds: string[];
  createdAt: string;
}

interface SuccessResponse {
  chats: UserChatResponse[];
}

interface ErrorResponse {
  error: string;
}

type ApiResponse = SuccessResponse | ErrorResponse;

interface ChatSummary {
  chatId: string;
  type: ChatType;
  memberIds: string[];
  createdAt: Date;
}

function parseMembership(value: unknown): ChatSummary {
  if (!isRecord(value) || !isRecord(value.chat)) {
    throw new Error("Chat membership query returned invalid associated data.");
  }

  const chat = value.chat;
  const type = chat.type;
  if (
    typeof chat.id !== "string" ||
    (type !== "ONE_TO_ONE" && type !== "GROUP") ||
    !(chat.createdAt instanceof Date) ||
    !Array.isArray(chat.members)
  ) {
    throw new Error("Chat membership query returned invalid chat data.");
  }

  const memberIds = chat.members.map((member: unknown) => {
    if (!isRecord(member) || typeof member.userId !== "string") {
      throw new Error("Chat membership query returned invalid member data.");
    }

    return member.userId;
  });

  return {
    chatId: chat.id,
    type,
    memberIds: [...new Set(memberIds)],
    createdAt: chat.createdAt,
  };
}

export async function getUserChats(
  req: Request<{ userId: string } & ParamsDictionary, ApiResponse, unknown>,
  res: Response<ApiResponse>,
): Promise<void> {
  const rawUserId = req.params.userId;

  if (typeof rawUserId !== "string" || !isUuid(rawUserId.trim())) {
    res.status(400).json({ error: "userId must be a valid UUID." });
    return;
  }

  const userId = rawUserId.trim().toLowerCase();

  try {
    const user = await User.findByPk(userId, { attributes: ["id"] });
    if (!user) {
      res.status(404).json({ error: "User not found." });
      return;
    }

    const memberships = await ChatMember.findAll({
      attributes: ["id", "chatId"],
      where: { userId },
      include: [
        {
          model: Chat,
          as: "chat",
          attributes: ["id", "type", "createdAt"],
          required: true,
          include: [
            {
              model: ChatMember,
              as: "members",
              attributes: ["id", "userId"],
              required: false,
            },
          ],
        },
      ],
      order: [[{ model: Chat, as: "chat" }, "createdAt", "DESC"]],
    });

    const chatsById = new Map<string, ChatSummary>();
    for (const membership of memberships) {
      const summary = parseMembership(membership.get({ plain: true }));
      chatsById.set(summary.chatId, summary);
    }

    const chats = [...chatsById.values()]
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .map(({ chatId, type, memberIds, createdAt }) => ({
        chatId,
        type,
        memberIds,
        createdAt: createdAt.toISOString(),
      }));

    res.status(200).json({ chats });
  } catch (error: unknown) {
    console.error("Failed to retrieve user chats:", error);
    res.status(500).json({ error: "Unable to retrieve user chats." });
  }
}
