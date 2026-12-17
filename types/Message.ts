export interface ChatMessage {
    id: string;
    sender_id: string; // uuid
    receiver_id: string; // uuid
    // receiver_name: string;
    sender_name: string;
    sender_type: 'EXPERT' | 'STUDENT' | 'PEER' | 'ADMIN';
    // receiver_type: 'EXPERT' | 'STUDENT' | 'PEER' | 'ADMIN';
    message: string;
    created_at: string;
    is_read?: boolean;
    /** Quote-reply: asal message ki id, saada message par null. */
    reply_to?: string | null;
}

export interface GroupedConversation {
    sender_id: string; // uuid
    sender_name: string;
    sender_type: string;
    latest_message: string;
    latest_timestamp: string;
    message_count: number;
    is_read?: boolean;
    sender_profile_picture_index?: number | null;
    unread_count?: number;
}


export interface Conversation {
  id: string;
  participantId: string; // uuid
  participantName: string;
  participantType: 'student' | 'expert' | 'peer' | 'admin';
  lastMessage: string;
  timestamp: string;
  unreadCount: number;
  profilePic: number | null;
  isOnline: boolean;
}

export interface ReceivedMessage {
  id: string;
  sender_id: string; // uuid
  receiver_id: string; // uuid
  sender_name: string;
  sender_type: 'student' | 'expert' | 'peer' | 'admin';
  message: string;
  created_at: string;
  is_read: boolean;
  profilePic?: number | null;
  /** Actual sender when sender_id holds the conversation partner. */
  originalSenderId?: string;
}