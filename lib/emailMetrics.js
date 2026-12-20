// Local events are evidence of a recorded send, never proof of delivery or interest.
function sentRecord(email) {
  return email.sentAt instanceof Date && Number.isFinite(email.sentAt.getTime())
    && email.status !== 'failed';
}

function eventStatus(email) {
  if (email.status === 'failed') return 'failed';
  if (email.bounced || email.status === 'bounced') return 'bounced';
  if (!sentRecord(email)) return 'pending';
  if (email.replied) return 'replied';
  if (email.clicked) return 'clicked';
  return email.opened ? 'opened' : 'sent';
}

function emailMetrics(emails) {
  const sent = emails.filter(sentRecord);
  const count = field => sent.filter(email => email[field]).length;
  const rate = value => sent.length ? (value * 100 / sent.length).toFixed(2) : null;
  const opened = count('opened');
  const clicked = count('clicked');
  const replied = count('replied');
  return {
    total: emails.length,
    sent: sent.length,
    failed: emails.filter(e => e.status === 'failed').length,
    bounced: emails.filter(e => eventStatus(e) === 'bounced').length,
    pending: emails.filter(e => eventStatus(e) === 'pending').length,
    delivered: null,
    opened, clicked, replied,
    openRate: rate(opened),
    clickRate: rate(clicked),
    replyRate: rate(replied)
  };
}

module.exports = { sentRecord, emailMetrics, eventStatus };
