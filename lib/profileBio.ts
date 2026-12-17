// Bio dikhane ke chhote helpers: khaali bio kuch nahi dikhata,
// popup mein "No bio" aata hai. Role naam sab jagah ek jaisa.

export function cleanBio(bio: unknown): string {
  return typeof bio === 'string' ? bio.trim() : '';
}

export function roleLabel(type: unknown): string {
  switch (typeof type === 'string' ? type.trim().toUpperCase() : '') {
    case 'STUDENT': return 'Student';
    case 'PEER': return 'Peer Listener';
    case 'EXPERT': return 'Expert';
    case 'ADMIN': return 'Admin';
    default: return '';
  }
}
