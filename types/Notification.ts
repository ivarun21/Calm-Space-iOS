export type Notification = {
  id: string;
  sender_id: string; 
  sender_name: string;
  sender_type: 'STUDENT' | 'EXPERT' | 'PEER' | 'ADMIN';
  // Live DB enum notification_receiver_type has no 'ADMIN' value.
  receiver_type: 'STUDENTS' | 'EXPERTS' | 'PEERS' | 'ALL';
  title: string;
  message: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  is_read: boolean;
  created_at: string;
};
