package com.wordsteps.study;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;

// Separate from the disposable AI request log. Small rows fit in a CursorWindow.
final class StudyStore extends SQLiteOpenHelper {
    StudyStore(Context context) { super(context.getApplicationContext(), "study.db", null, 2); }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE parts (id INTEGER PRIMARY KEY, body TEXT NOT NULL)");
        createDetails(db);
    }
    private void createDetails(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE details (id INTEGER, seq INTEGER, body TEXT NOT NULL, PRIMARY KEY(id,seq))");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion == 1 && newVersion == 2) createDetails(db);
        else throw new IllegalStateException("Unsupported study database version");
    }
    int count() {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM parts", null)) {
            return c.moveToFirst() ? c.getInt(0) : -1;
        } catch (RuntimeException e) { return -1; }
    }
    String read(int index) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT body FROM parts WHERE id=?",
                new String[]{String.valueOf(index)})) {
            return c.moveToFirst() ? c.getString(0) : null;
        } catch (RuntimeException e) { return null; }
    }
    String details(int start) {
        try (Cursor c = getReadableDatabase().rawQuery(
                "SELECT id,body FROM details WHERE id>=? AND id<? ORDER BY id,seq",
                new String[]{String.valueOf(start),String.valueOf(start+16)})) {
            StringBuilder result = new StringBuilder("{");
            int last = -1;
            while (c.moveToNext()) {
                int id = c.getInt(0);
                if (id != last) {
                    if (last != -1) result.append(',');
                    result.append('"').append(id).append("\":");
                    last = id;
                }
                result.append(c.getString(1));
            }
            return result.append('}').toString();
        } catch (RuntimeException e) { return null; }
    }
    boolean commit(int size, String changes, String edits) {
        if (size < 1) return false;
        try {
            JSONArray rows = new JSONArray(changes);
            JSONArray details = new JSONArray(edits);
            SQLiteDatabase db = getWritableDatabase();
            db.beginTransaction();
            try {
                for (int i=0; i<details.length(); i++) {
                    JSONArray edit = details.getJSONArray(i);
                    int id = edit.getInt(0);
                    db.delete("details", "id=?", new String[]{String.valueOf(id)});
                    if (edit.isNull(1)) continue;
                    String text = edit.getString(1);
                    int seq = 0;
                    for (int pos=0; pos<text.length();) {
                        int end = Math.min(pos+65536, text.length());
                        if (end<text.length() && Character.isHighSurrogate(text.charAt(end-1))) end--;
                        db.execSQL("INSERT INTO details VALUES (?,?,?)", new Object[]{id,seq++,text.substring(pos,end)});
                        pos = end;
                    }
                }
                for (int i = 0; i < rows.length(); i++) {
                    JSONArray row = rows.getJSONArray(i);
                    int id = row.getInt(0);
                    String body = row.getString(1);
                    if (id < 0 || id >= size || body.isEmpty() || body.length() > 65536) return false;
                    db.execSQL("INSERT OR REPLACE INTO parts VALUES (?,?)", new Object[]{id, body});
                }
                db.delete("parts", "id>=?", new String[]{String.valueOf(size)});
                if (count() != size) return false;
                db.setTransactionSuccessful();
            } finally { db.endTransaction(); }
            return true;
        } catch (Exception e) { return false; }
    }
}
