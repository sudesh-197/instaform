# Love Edition

Run `npm install` and `npm run dev`.

## Connect Google Sheets and Drive (Apps Script)
1. Open your Google Sheet > Extensions > Apps Script. Paste `apps-script/Code.gs`.
2. Set `FOLDER_ID` (Drive folder ID) and `SECRET` (any random text).
3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Copy the Web app URL.
4. Copy `.env.example` to `.env.local` and set the URL and the same secret.
5. Restart `npm run dev` and submit a test.
