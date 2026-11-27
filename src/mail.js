// На арене одновременно путешествует одна открытка. Адресат — конкретный
// экземпляр буквы, даже если на поле несколько одинаковых знаков.
export function mailPair(candidates, residentId, mailbox, familiarity) {
  if (candidates.length < 2) return null;
  const distance = l => Math.hypot(l.x - mailbox.x, l.z - mailbox.z);
  const byBox = [...candidates].sort((a, b) => distance(a) - distance(b) || a.id - b.id);
  const senders = [...byBox].sort((a, b) => Number(b.id === residentId) - Number(a.id === residentId));
  for (const sender of senders) {
    const others = byBox.filter(l => l.id !== sender.id && !l.atHome);
    others.sort((a, b) => familiarity(sender.id, b.id) - familiarity(sender.id, a.id)
      || Math.hypot(a.x - sender.x, a.z - sender.z) - Math.hypot(b.x - sender.x, b.z - sender.z) || a.id - b.id);
    if (others.length) return [sender.id, others[0].id];
  }
  return null;
}

export function meetingPlaces(recipient, post) {
  const side = post.x < recipient.x ? -1 : 1;
  return [[side, 0], [-side, 0], [0, 1], [0, -1], [side * 0.8, 0.6], [-side * 0.8, -0.6]]
    .map(([dx, dz]) => ({ x: recipient.x + 1.95 * dx, z: recipient.z + 1.95 * dz }));
}

const travelTime = (a, b) => Math.hypot(b.x - a.x, b.z - a.z) / 2.65;
function walk(from, to, age, duration) {
  const t = duration ? Math.min(1, Math.max(0, age / duration)) : 1;
  return { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t,
    heading: Math.atan2(to.x - from.x, to.z - from.z), walking: t < 1 };
}

export function createMail(activity, sender, recipient, post, meeting, still) {
  const from = { x: sender.root.position.x, z: sender.root.position.z };
  const toBox = travelTime(from, post);
  return { kind: 'mail', activity, senderId: sender.id, recipientId: recipient.id, glyph: recipient.char,
    from, post, meeting, toBox, toFriend: travelTime(post, meeting), age: still ? toBox : 0,
    held: false, delivered: false };
}

export function mailPose(mail) {
  if (mail.delivered) {
    const pose = walk(mail.from, mail.meeting, mail.age, mail.toFriend);
    return { ...pose, phase: pose.walking ? 'joining' : 'together' };
  }
  if (mail.age < mail.toBox) return { ...walk(mail.from, mail.post, mail.age, mail.toBox), phase: 'toBox' };
  const tripAge = mail.age - mail.toBox - 3.5;
  if (tripAge < 0) return { ...mail.post, walking: false, phase: 'writing' };
  const pose = walk(mail.post, mail.meeting, tripAge, mail.toFriend);
  return { ...pose, phase: pose.walking ? 'carrying' : tripAge < mail.toFriend + 1 ? 'greeting' : 'arrived' };
}

export function handOverMail(mail, senderPosition, still) {
  mail.delivered = true;
  mail.held = false;
  mail.from = { x: senderPosition.x, z: senderPosition.z };
  mail.toFriend = travelTime(mail.from, mail.meeting);
  mail.age = still ? mail.toFriend : 0;
}
