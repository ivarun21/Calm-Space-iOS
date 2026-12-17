import MessagesPage from '@/src/features/student/screens/MessagesScreen';

// Admin uses the same calm inbox and people search; chats stay inside
// the admin panel so the navigation guard keeps the role area intact.
export default function AdminMessagesScreen() {
  return <MessagesPage chatPathname="/admin/chat" />;
}
