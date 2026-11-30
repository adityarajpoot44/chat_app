import { DataTypes, Model, Optional } from "sequelize";
import { sequelize } from "../config/database";

export type ChatType = "ONE_TO_ONE" | "GROUP";

export interface ChatAttributes {
  id: string;
  type: ChatType;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChatCreationAttributes
  extends Optional<ChatAttributes, "id" | "type" | "createdAt" | "updatedAt"> {}

export interface ChatInstance
  extends Model<ChatAttributes, ChatCreationAttributes>,
    ChatAttributes {}

export const Chat = sequelize.define<ChatInstance, ChatCreationAttributes>(
  "Chat",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    type: {
      type: DataTypes.ENUM("ONE_TO_ONE", "GROUP"),
      allowNull: false,
      defaultValue: "ONE_TO_ONE",
    },
  },
  {
    tableName: "chats",
    timestamps: true,
    underscored: true,
  },
);
