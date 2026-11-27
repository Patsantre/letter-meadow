// Один мяч, одно приглашение. Адресаты закреплены за пасом по id,
// поэтому уход буквы не меняет цель уже начатого жеста.
const durations = { invite: 0.9, answer: 0.72, flight: 0.85, look: 0.55, decline: 0.7 };

export function advanceBall(activity, now, positionOf, familiarity, onCatch) {
  const players = activity.entries.filter(entry => !entry.watching);
  let pass = activity.pass;
  const holder = players.find(entry => entry.id === pass?.from) ?? players[0];
  if (!holder) return (activity.pass = null);

  function start(phase, from, to = null) {
    pass = { phase, from, to, since: now, progress: 0 };
    activity.pass = pass;
  }
  function invite(from) {
    const others = players.filter(entry => entry.id !== from);
    const guest = others.find(entry => entry.id === activity.invitedGuest);
    const i = players.findIndex(entry => entry.id === from);
    const next = guest ?? (others.length ? players[(i + 1) % players.length] : null);
    start(next ? 'invite' : 'hold', from, next?.id);
  }

  if (!pass || holder.id !== pass.from) invite(holder.id);
  const target = players.find(entry => entry.id === pass.to);
  if (pass.to != null && !target) {
    const departingId = pass.to;
    const departed = positionOf(departingId) ?? pass.target;
    start('look', holder.id);
    pass.follow = departingId;
    pass.target = departed && { x: departed.x, z: departed.z };
  }
  if (pass.phase === 'hold' && players.length > 1) invite(holder.id);
  if (pass.phase === 'invite' && activity.invitedGuest != null && holder.id !== activity.invitedGuest
      && pass.to !== activity.invitedGuest && players.some(e => e.id === activity.invitedGuest)) invite(holder.id);

  const duration = durations[pass.phase];
  pass.progress = duration ? Math.min(1, (now - pass.since) / duration) : 0;
  if (pass.progress >= 1) {
    switch (pass.phase) {
      case 'invite': {
        const receiver = players.find(entry => entry.id === pass.to);
        const declines = receiver?.guest && receiver.personality === 'sleepy' && !familiarity(pass.from, pass.to);
        start(declines ? 'decline' : 'answer', pass.from, pass.to);
        break;
      }
      case 'answer': start('flight', pass.from, pass.to); break;
      case 'flight':
        onCatch(pass.from, pass.to);
        if (pass.to === activity.invitedGuest) activity.invitedGuest = null;
        invite(pass.to);
        break;
      case 'decline':
        target.watching = true;
        activity.invitedGuest = null;
        start('look', holder.id);
        break;
      case 'look': invite(holder.id); break;
    }
  }
  const focus = pass.to ?? pass.follow;
  if (focus != null) {
    const pos = positionOf(focus);
    if (pos) pass.target = { x: pos.x, z: pos.z };
  }
  return pass;
}
