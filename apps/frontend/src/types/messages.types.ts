
export type MessageChannel = 'whatsapp' | 'email' | 'chat';

export type MessageSender = 'contact' | 'user' | 'ai_suggestion';

export interface Message {
  id: string;
  conversationId: string;
  sender: MessageSender;
  content: string;
  createdAt: Date;
}

export interface Conversation {
  id: string;
  contactName: string;
  contactEmail?: string;
  channel: MessageChannel;
  avatarColor: string;
  unreadCount: number;
  lastMessageAt: Date;
}
