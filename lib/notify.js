const { run, all } = require('./db');

function notify(userId, type, title, message, link = null) {
  run('INSERT INTO Notifications (user_id, type, title, message, link) VALUES (?, ?, ?, ?, ?)', userId, type, title, message, link);
}

function notifyStaff(type, title, message, link = null) {
  for (const u of all("SELECT user_id FROM Users WHERE role IN ('staff', 'admin')")) notify(u.user_id, type, title, message, link);
}

module.exports = { notify, notifyStaff };
