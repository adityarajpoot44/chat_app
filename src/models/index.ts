import { Chat } from "./Chat";
import { ChatMember } from "./ChatMember";
import { User } from "./User";

User.hasMany(ChatMember, {
  foreignKey: "userId",
  as: "memberships",
});

Chat.hasMany(ChatMember, {
  foreignKey: "chatId",
  as: "members",
});

ChatMember.belongsTo(User, {
  foreignKey: "userId",
  as: "user",
});

ChatMember.belongsTo(Chat, {
  foreignKey: "chatId",
  as: "chat",
});

export { Chat, ChatMember, User };
