// Одна и та же открытка следует за отправителем и принимает палец, мышь
// или клавиатуру. Смена сцены обрывает захват прежней открытки.
export function createMailUI({ choose, take, deliver, returnCard, letterAt }) {
  const dialog = document.querySelector('#mail-dialog');
  const card = document.querySelector('#mail-card');
  const glyph = document.querySelector('#mail-glyph');
  const stamp = document.querySelector('#mail-stamp');
  const recipient = document.querySelector('#mail-recipient');
  let current = null, drag = null, requestedSender = null;
  function position(node, p) {
    node.style.transform = 'translate(' + Math.round(p.x) + 'px,' + Math.round(p.y) + 'px) translate(-50%,-50%)';
  }
  dialog.addEventListener('close', () => {
    const sender = requestedSender;
    requestedSender = null;
    if (dialog.returnValue === 'ball' || dialog.returnValue === 'sandbox') choose(dialog.returnValue, sender);
  });
  card.addEventListener('pointerdown', e => {
    if (!current || e.button !== 0 || drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, wasHeld: current.held };
    card.setPointerCapture(e.pointerId);
    take();
  });
  card.addEventListener('pointermove', e => {
    if (e.pointerId !== drag?.id) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) drag.moved = true;
    if (drag.moved) position(card, { x: e.clientX, y: e.clientY });
  });
  card.addEventListener('pointerup', e => {
    if (e.pointerId !== drag?.id) return;
    const { moved, wasHeld } = drag;
    drag = null;
    if (!moved) {
      if (wasHeld) returnCard();
      return;
    }
    const letter = letterAt(e.clientX, e.clientY);
    const rect = recipient.getBoundingClientRect();
    const near = Math.hypot(e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2) <= rect.width / 2;
    deliver(letter?.id ?? (near ? current?.recipientId : null));
  });
  function lost(e) {
    if (e.pointerId !== drag?.id) return;
    drag = null;
    returnCard();
  }
  card.addEventListener('pointercancel', lost);
  card.addEventListener('lostpointercapture', lost);
  card.addEventListener('click', e => { if (e.detail === 0 && current) current.held ? returnCard() : take(); });
  card.addEventListener('keydown', e => { if (e.key === 'Escape' && current?.held) returnCard(); });
  recipient.addEventListener('click', () => { if (current?.held) deliver(current.recipientId); });
  return {
    open(sender = null) {
      if (dialog.open) return;
      requestedSender = sender;
      dialog.returnValue = '';
      dialog.showModal();
    },
    get choosing() { return dialog.open; },
    update(mail, cardPoint, recipientPoint) {
      if (!mail && !current) return;
      if (current !== mail) {
        drag = null;
        if (mail) {
          glyph.textContent = mail.glyph;
          stamp.setAttribute('href', '#mail-' + mail.activity + '-art');
          recipient.setAttribute('aria-label', 'Вручить открытку букве «' + mail.glyph + '»');
        }
        current = mail;
      }
      card.hidden = !mail;
      recipient.hidden = !mail?.held;
      if (!mail) return;
      if (card.getAttribute('aria-pressed') !== String(mail.held)) {
        card.setAttribute('aria-pressed', String(mail.held));
      }
      const label = (mail.held ? 'Вернуть отправителю' : 'Взять открытку для «' + mail.glyph + '»')
        + (mail.activity === 'ball' ? ' — в мяч' : ' — в песочницу');
      if (card.title !== label) { card.title = label; card.setAttribute('aria-label', label); }
      if (!drag?.moved) position(card, cardPoint);
      if (mail.held) position(recipient, recipientPoint);
    },
  };
}
