import { DataTypes, Model, Optional } from "sequelize";
import { sequelize } from "../config/database";
import { Chat } from "./Chat";
import { User } from "./User";

export interface ChatMemberAttributes {
  id: string;
  userId: string;
  chatId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChatMemberCreationAttributes
  extends Optional<
    ChatMemberAttributes,
    "id" | "createdAt" | "updatedAt"
  > {}

export interface ChatMemberInstance
  extends Model<ChatMemberAttributes, ChatMemberCreationAttributes>,
    ChatMemberAttributes {}

export const ChatMember = sequelize.define<
  ChatMemberInstance,
  ChatMemberCreationAttributes
>(
  "ChatMember",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: User, key: "id" },
    },
    chatId: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: Chat, key: "id" },
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    tableName: "chat_members",
    timestamps: true,
    underscored: true,
    indexes: [
      {
        name: "chat_members_user_id_chat_id_unique",
        unique: true,
        fields: ["userId", "chatId"],
      },
    ],
  },
);
