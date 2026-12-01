// Paste this into Extensions > Apps Script inside your Google Sheet.
// 1) Set FOLDER_ID to your Drive folder ID.  2) Set SECRET to any random text
//    (use the same text in .env.local).  3) Deploy > New deployment > Web app,
//    Execute as: Me, Who has access: Anyone.

const FOLDER_ID = 'PASTE_YOUR_DRIVE_FOLDER_ID';
const SECRET = 'PASTE_A_RANDOM_SECRET';

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function safeCell(value) {
  const s = String(value || '');
  return /^[=+\-@]/.test(s) ? "'" + s : s; // stop spreadsheet formula injection
}

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.secret !== SECRET) return reply({ error: 'Unauthorized' });
    const parent = DriveApp.getFolderById(FOLDER_ID);

    if (d.action === 'start') {
      const folder = parent.createFolder('Love Edition - ' + Utilities.getUuid());
      return reply({ folderId: folder.getId() });
    }

    // Only allow writing into folders created inside the submissions folder
    const folder = DriveApp.getFolderById(String(d.folderId));
    const parents = folder.getParents();
    if (!parents.hasNext() || parents.next().getId() !== FOLDER_ID) {
      return reply({ error: 'Bad folder' });
    }

    if (d.action === 'photo') {
      const bytes = Utilities.base64Decode(d.data);
      const blob = Utilities.newBlob(bytes, d.mimeType, String(d.fileName).slice(0, 150));
      folder.createFile(blob);
      return reply({ ok: true });
    }

    if (d.action === 'finish') {
      const name = String(d.name || '').trim().slice(0, 150);
      if (!name) return reply({ error: 'Name required' });
      const lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        SpreadsheetApp.getActiveSpreadsheet().getSheets()[0]
          .appendRow([safeCell(name), folder.getUrl(), safeCell(String(d.text || '').slice(0, 200))]);
      } finally {
        lock.releaseLock();
      }
      return reply({ ok: true });
    }

    return reply({ error: 'Unknown action' });
  } catch (err) {
    return reply({ error: String(err) });
  }
}
